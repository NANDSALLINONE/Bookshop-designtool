CREATE OR REPLACE FUNCTION public.pos_checkout(p_id uuid, p_lines jsonb, p_discount numeric, p_payment text, p_received numeric, p_customer text)
 RETURNS pos_sales
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ declare l jsonb; i pos_items; q numeric; pr numeric; nm text; unit_cost_snapshot numeric; sold_item uuid; stock_deducted boolean; tot numeric:=0; result pos_sales; out_lines jsonb:='[]'; cfg jsonb; begin if not pos_allowed() then raise exception 'Access denied'; end if; perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0)); select * into result from pos_sales where id=p_id and owner=auth.uid(); if found then return result; end if; if jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines) not between 1 and 500 then raise exception 'Invalid bill'; end if; for l in select value from jsonb_array_elements(p_lines) loop unit_cost_snapshot:=null; sold_item:=null; stock_deducted:=false; q:=(l->>'qty')::numeric; pr:=(l->>'price')::numeric; nm:=l->>'name'; if q is null or pr is null or q<=0 or q>100000 or pr<0 or pr>10000000 or nm is null or trim(nm)='' then raise exception 'Invalid line'; end if; if nullif(l->>'id','') is not null then select * into i from pos_items where id=(l->>'id')::uuid and owner=auth.uid() and active for update; if not found then raise exception 'Item unavailable'; end if; nm:=i.name; sold_item:=i.id; unit_cost_snapshot:=i.unit_cost; if i.tracked and pos_allowed(true) then update pos_items set qty=qty-q where id=i.id and qty>=q; if not found then raise exception 'Insufficient stock: %',nm; end if; stock_deducted:=true; insert into pos_movements(owner,item,delta,reason) values(auth.uid(),i.id,-q,'Sale '||p_id); end if; end if; tot:=tot+round(q*pr,2); out_lines:=out_lines||jsonb_build_array(jsonb_build_object('name',nm,'qty',q,'price',pr,'amount',round(q*pr,2),'cost',unit_cost_snapshot,'item',sold_item,'stock_deducted',stock_deducted)); end loop; if p_discount is null or p_discount<0 or p_discount>tot or p_payment not in ('Cash','Card','Bank') or p_received is null or p_received<tot-p_discount then raise exception 'Invalid payment'; end if; select config into cfg from pos_settings where owner=auth.uid(); insert into pos_sales(id,owner,lines,total,discount,payment,received,customer,config) values(p_id,auth.uid(),out_lines,tot-p_discount,p_discount,p_payment,p_received,coalesce(p_customer,''),(coalesce(cfg,'{}') - 'ns_returns' - 'ns_bill_details')) returning * into result; return result; end $function$;

CREATE OR REPLACE FUNCTION public.pos_adjust(p_item uuid, p_delta numeric, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ begin if not pos_allowed(true) or p_delta=0 or trim(p_reason)='' then raise exception 'Invalid adjustment'; end if; perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0)); update pos_items set qty=qty+p_delta where id=p_item and owner=auth.uid() and tracked and qty+p_delta>=0; if not found then raise exception 'Invalid item or insufficient stock'; end if; insert into pos_movements(owner,item,delta,reason) values(auth.uid(),p_item,p_delta,p_reason); end $function$;

create index if not exists pos_movements_owner_item_id_idx on public.pos_movements(owner,item,id);
create index if not exists pos_movements_owner_reason_idx on public.pos_movements(owner,reason);
create index if not exists pos_sales_return_owner_idx on public.pos_sales(owner) where config ? 'ns_returns';

create function ns_pos_private.checkout_with_details(
    p_id uuid, p_lines jsonb, p_discount numeric, p_payment text, p_received numeric,
    p_customer text, p_warranty text, p_remark text
)
returns public.pos_sales language plpgsql security definer set search_path = ''
as $$
declare
    account uuid := auth.uid();
    sale public.pos_sales;
    details jsonb := jsonb_strip_nulls(jsonb_build_object(
        'warranty',nullif(btrim(p_warranty),''),'remark',nullif(btrim(p_remark),'')
    ));
begin
    if account is null or not public.pos_allowed() then raise exception 'POS access required'; end if;
    if length(coalesce(p_warranty,''))>1000 or length(coalesce(p_remark,''))>1000 then
        raise exception 'Warranty and remarks can each contain up to 1,000 characters';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(account::text,0));
    select * into sale from public.pos_sales where owner=account and id=p_id;
    if found then return sale; end if;
    sale := public.pos_checkout(p_id,p_lines,p_discount,p_payment,p_received,p_customer);
    if details <> '{}'::jsonb then
        update public.pos_sales set config=config||jsonb_build_object('ns_bill_details',details)
        where owner=account and id=p_id returning * into sale;
    end if;
    return sale;
end;
$$;

create function public.pos_checkout_with_details(
    p_id uuid, p_lines jsonb, p_discount numeric, p_payment text, p_received numeric,
    p_customer text, p_warranty text, p_remark text
)
returns public.pos_sales language sql set search_path = ''
as $$
    select ns_pos_private.checkout_with_details(p_id,p_lines,p_discount,p_payment,p_received,p_customer,p_warranty,p_remark)
$$;

-- Returns are part of the original sale's JSON receipt data, so existing account backups
-- retain the return receipts and refund limits. Stock movements remain auditable separately.
create function ns_pos_private.record_return(p_id uuid,p_sale uuid,p_lines jsonb,p_remark text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
    account uuid := auth.uid();
    sale public.pos_sales;
    prior jsonb;
    result jsonb;
    row_data jsonb;
    original jsonb;
    returned_lines jsonb := '[]'::jsonb;
    line_indexes integer[] := '{}';
    line_index integer;
    quantity numeric;
    already numeric;
    original_qty numeric;
    gross_before numeric;
    gross_total numeric;
    line_net numeric;
    refund numeric;
    refund_total numeric := 0;
    stock_item uuid;
    stock_taken numeric;
    stock_returned numeric;
    matched_items uuid[];
    sale_reason text := 'Sale '||p_sale;
begin
    if account is null or not public.pos_allowed() then raise exception 'POS access required'; end if;
    if p_id is null or p_sale is null or jsonb_typeof(p_lines) is distinct from 'array'
        or length(coalesce(p_remark,''))>1000 then raise exception 'Invalid return'; end if;
    if jsonb_array_length(p_lines) not between 1 and 500 then raise exception 'Select items to return'; end if;
    perform pg_advisory_xact_lock(hashtextextended(account::text,0));
    select * into sale from public.pos_sales where owner=account and id=p_sale for update;
    if not found then raise exception 'Original invoice not found'; end if;
    prior := coalesce(sale.config->'ns_returns','[]'::jsonb);
    select value into result from jsonb_array_elements(prior) where value->>'id'=p_id::text;
    if found then return result; end if;
    select sum((line->>'amount')::numeric) into gross_total from jsonb_array_elements(sale.lines) line;
    for row_data in select value from jsonb_array_elements(p_lines) loop
        line_index := (row_data->>'line')::integer;
        quantity := (row_data->>'qty')::numeric;
        if line_index is null or line_index<0 or line_index>=jsonb_array_length(sale.lines)
           or line_index=any(line_indexes) or quantity is null or quantity not between 0.001 and 100000
           or quantity<>trunc(quantity,3) then raise exception 'Invalid return line or quantity'; end if;
        line_indexes := array_append(line_indexes,line_index);
        original := sale.lines->line_index;
        original_qty := (original->>'qty')::numeric;
        select coalesce(sum((l->>'qty')::numeric),0) into already
          from jsonb_array_elements(prior) r cross join lateral jsonb_array_elements(r->'lines') l
          where (l->>'line')::integer=line_index;
        if quantity+already>original_qty then raise exception 'Return exceeds the unreturned quantity for %',original->>'name'; end if;

        select coalesce(sum((l->>'amount')::numeric),0) into gross_before
          from jsonb_array_elements(sale.lines) with ordinality as lines(l,position)
          where position<=line_index;
        line_net := case when gross_total>0 then
            round((gross_before+(original->>'amount')::numeric)*sale.total/gross_total,2)
            -round(gross_before*sale.total/gross_total,2) else 0 end;
        refund := round(line_net*(already+quantity)/original_qty,2)-round(line_net*already/original_qty,2);

        stock_item := null;
        if original ? 'stock_deducted' then
            if (original->>'stock_deducted')::boolean then stock_item := (original->>'item')::uuid; end if;
        else
            -- Older bills have no item ID. Restore only a unique line-to-movement match.
            select array_agg(distinct m.item) into matched_items
            from public.pos_movements m join public.pos_items i on i.id=m.item and i.owner=account
            where m.owner=account and m.reason=sale_reason and m.delta=-original_qty
              and i.name=original->>'name';
            if cardinality(matched_items)=1 and
                (select count(*) from jsonb_array_elements(sale.lines) old_line
                 where old_line->>'name'=original->>'name' and (old_line->>'qty')::numeric=original_qty)=1 then
                stock_item := matched_items[1];
            elsif exists (
                select 1 from public.pos_movements m join public.pos_items i on i.id=m.item
                where m.owner=account and m.reason=sale_reason and (
                    coalesce(cardinality(matched_items),0)>0 or
                    (select count(*) from jsonb_array_elements(sale.lines) old_line
                     where old_line->>'name'=i.name and (old_line->>'qty')::numeric=-m.delta)<>1
                )
            ) then
                raise exception 'Stock cannot be matched safely for this older invoice line';
            end if;
        end if;
        if stock_item is not null then
            if not public.pos_allowed(true) then raise exception 'Stock access is required to return this item'; end if;
            select coalesce(-sum(delta),0) into stock_taken from public.pos_movements
            where owner=account and item=stock_item and reason=sale_reason and delta<0;
            select coalesce(sum((l->>'qty')::numeric),0) into stock_returned
            from jsonb_array_elements(prior) r cross join lateral jsonb_array_elements(r->'lines') l
            where l->>'restocked_item'=stock_item::text;
            if stock_taken<stock_returned+quantity then
                raise exception 'Original stock movement could not be confirmed for %',original->>'name';
            end if;
            update public.pos_items set qty=qty+quantity where owner=account and id=stock_item;
            if not found then raise exception 'Original product is no longer available'; end if;
            insert into public.pos_movements(owner,item,delta,reason)
                values(account,stock_item,quantity,'Return '||p_id||' · Invoice '||sale.number);
        end if;
        returned_lines := returned_lines||jsonb_build_array(jsonb_build_object(
            'line',line_index,'item',coalesce(original->>'item',stock_item::text),
            'name',original->>'name','qty',quantity,'amount',refund,'cost',original->'cost','restocked_item',stock_item
        ));
        refund_total := refund_total+refund;
    end loop;
    result := jsonb_build_object('id',p_id,'sale_id',sale.id,'number',sale.number,
        'created_at',clock_timestamp(),'payment',sale.payment,'total',refund_total,
        'lines',returned_lines,'remark',btrim(coalesce(p_remark,'')));
    update public.pos_sales set config=jsonb_set(config,'{ns_returns}',prior||jsonb_build_array(result),true)
        where id=p_sale and owner=account;
    return result;
end;
$$;

create function public.pos_record_return(p_id uuid,p_sale uuid,p_lines jsonb,p_remark text)
returns jsonb language sql set search_path = ''
as $$ select ns_pos_private.record_return(p_id,p_sale,p_lines,p_remark) $$;

create function public.pos_return_history(p_start timestamptz,p_end timestamptz,p_offset integer default 0)
returns setof jsonb language sql stable set search_path = ''
as $$
    select refund
    from public.pos_sales s cross join lateral jsonb_array_elements(s.config->'ns_returns') refund
    where s.owner=(select auth.uid()) and s.config ? 'ns_returns'
        and (refund->>'created_at')::timestamptz>=p_start and (refund->>'created_at')::timestamptz<p_end
    order by (refund->>'created_at')::timestamptz,refund->>'id'
    limit 500 offset greatest(p_offset,0)
$$;

create function ns_pos_private.grn_editable(p_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
    account uuid := auth.uid();
    receipt public.pos_grns;
    line jsonb;
    item_id uuid;
    first_movement bigint;
    original_pattern text;
    edit_reason text := 'GRN edit '||p_id;
begin
    if account is null or not public.pos_allowed(true) then return false; end if;
    select * into receipt from public.pos_grns where owner=account and id=p_id;
    if not found then return false; end if;
    original_pattern := 'GRN-'||receipt.number||' · %';
    for line in select value from jsonb_array_elements(receipt.lines) loop
        item_id := (line->>'item')::uuid;
        select min(id) into first_movement from public.pos_movements
        where owner=account and item=item_id and delta>0
            and (reason like original_pattern or reason=edit_reason);
        if first_movement is null or exists (
            select 1 from public.pos_movements
            where owner=account and item=item_id and id>first_movement
                and reason<>edit_reason
        ) then return false; end if;
    end loop;
    return true;
end;
$$;

create function public.pos_grn_editable(p_id uuid)
returns boolean language sql set search_path = ''
as $$ select ns_pos_private.grn_editable(p_id) $$;

create function ns_pos_private.edit_grn(
    p_id uuid,p_supplier uuid,p_reference text,p_lines jsonb,p_expected jsonb
)
returns public.pos_grns language plpgsql security definer set search_path = ''
as $$
declare
    account uuid := auth.uid();
    receipt public.pos_grns;
    supplier_record public.pos_suppliers;
    product public.pos_items;
    entry jsonb;
    item_id uuid;
    quantity numeric;
    cost numeric;
    item_ids uuid[] := '{}';
    new_lines jsonb := '[]'::jsonb;
    ref text := btrim(coalesce(p_reference,''));
    payload jsonb := jsonb_build_object('supplier',p_supplier,'reference',ref,'lines',p_lines);
    change record;
begin
    if account is null or not public.pos_allowed(true) then raise exception 'Stock access required'; end if;
    if p_id is null or p_supplier is null or length(ref)>120 or jsonb_typeof(p_lines) is distinct from 'array' then
        raise exception 'Invalid goods received note';
    end if;
    if jsonb_array_length(p_lines) not between 1 and 100 then raise exception 'Enter between 1 and 100 items'; end if;
    perform pg_advisory_xact_lock(hashtextextended(account::text,0));
    select * into receipt from public.pos_grns where owner=account and id=p_id for update;
    if not found then raise exception 'Goods received note not found'; end if;
    if receipt.request_payload=payload then return receipt; end if;
    if receipt.request_payload is distinct from p_expected then
        raise exception 'This GRN changed. Reopen it from GRN history.';
    end if;
    if not ns_pos_private.grn_editable(p_id) then
        raise exception 'This GRN cannot be edited because related stock has moved or its posting could not be confirmed';
    end if;
    select * into supplier_record from public.pos_suppliers
      where id=p_supplier and owner=account and (active or id=receipt.supplier) for share;
    if not found then raise exception 'Select a supplier for this shop'; end if;
    for entry in select value from jsonb_array_elements(p_lines) loop
        item_id := (entry->>'item')::uuid;
        quantity := (entry->>'qty')::numeric;
        cost := (entry->>'cost')::numeric;
        if item_id is null or item_id=any(item_ids) or quantity is null or quantity not between 0.001 and 100000
          or quantity<>trunc(quantity,3) or (cost is not null and (cost not between 0 and 9999999 or cost<>trunc(cost,2))) then
            raise exception 'Invalid or duplicate GRN item';
        end if;
        item_ids := array_append(item_ids,item_id);
        select * into product from public.pos_items i where i.id=item_id and i.owner=account and i.tracked
            and (i.active or exists (select 1 from jsonb_array_elements(receipt.lines) l where l->>'item'=item_id::text))
            for update;
        if not found then raise exception 'An item is unavailable or is not tracked'; end if;
        new_lines := new_lines||jsonb_build_array(jsonb_build_object('item',item_id,'name',product.name,'qty',quantity,'cost',cost));
    end loop;
    for change in
        select item,sum(delta) delta from (
            select (l->>'item')::uuid item,-(l->>'qty')::numeric delta from jsonb_array_elements(receipt.lines) l
            union all
            select (l->>'item')::uuid,(l->>'qty')::numeric from jsonb_array_elements(new_lines) l
        ) quantities group by item having sum(delta)<>0 order by item
    loop
        perform public.pos_adjust(change.item,change.delta,'GRN edit '||p_id);
    end loop;
    update public.pos_grns set supplier=p_supplier,supplier_name=supplier_record.name,supplier_reference=ref,
        lines=new_lines,request_payload=payload where id=p_id and owner=account returning * into receipt;
    return receipt;
end;
$$;

create function public.pos_edit_grn(p_id uuid,p_supplier uuid,p_reference text,p_lines jsonb,p_expected jsonb)
returns public.pos_grns language sql set search_path = ''
as $$ select ns_pos_private.edit_grn(p_id,p_supplier,p_reference,p_lines,p_expected) $$;

revoke all on function
    ns_pos_private.checkout_with_details(uuid,jsonb,numeric,text,numeric,text,text,text),
    public.pos_checkout_with_details(uuid,jsonb,numeric,text,numeric,text,text,text),
    ns_pos_private.record_return(uuid,uuid,jsonb,text),public.pos_record_return(uuid,uuid,jsonb,text),
    public.pos_return_history(timestamptz,timestamptz,integer),
    ns_pos_private.grn_editable(uuid),public.pos_grn_editable(uuid),
    ns_pos_private.edit_grn(uuid,uuid,text,jsonb,jsonb),public.pos_edit_grn(uuid,uuid,text,jsonb,jsonb)
    from public,anon,authenticated;
grant execute on function
    ns_pos_private.checkout_with_details(uuid,jsonb,numeric,text,numeric,text,text,text),
    public.pos_checkout_with_details(uuid,jsonb,numeric,text,numeric,text,text,text),
    ns_pos_private.record_return(uuid,uuid,jsonb,text),public.pos_record_return(uuid,uuid,jsonb,text),
    public.pos_return_history(timestamptz,timestamptz,integer),
    ns_pos_private.grn_editable(uuid),public.pos_grn_editable(uuid),
    ns_pos_private.edit_grn(uuid,uuid,text,jsonb,jsonb),public.pos_edit_grn(uuid,uuid,text,jsonb,jsonb)
    to authenticated;
