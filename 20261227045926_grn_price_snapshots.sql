-- Snapshot selling prices when products are received and preserve them when a GRN is edited.
CREATE OR REPLACE FUNCTION ns_pos_private.receive_grn(p_id uuid, p_supplier uuid, p_reference text, p_lines jsonb)
 RETURNS pos_grns
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
    account uuid := auth.uid();
    supplier_record public.pos_suppliers;
    receipt public.pos_grns;
    item public.pos_items;
    entry jsonb;
    item_id uuid;
    quantity numeric;
    unit_cost numeric;
    output_lines jsonb := '[]'::jsonb;
    item_ids uuid[] := '{}';
    ref text := trim(coalesce(p_reference,''));
    payload jsonb := jsonb_build_object('supplier',p_supplier,'reference',ref,'lines',p_lines);
begin
    if account is null or not public.pos_allowed(true) then
        raise exception 'Stock access required';
    end if;
    if p_id is null or p_supplier is null or length(ref)>120
        or jsonb_typeof(p_lines) is distinct from 'array' then
        raise exception 'Invalid goods received note';
    end if;
    if jsonb_array_length(p_lines) not between 1 and 100 then
        raise exception 'Enter between 1 and 100 items';
    end if;

    -- Use the same account lock as existing checkout for consistent sequencing.
    perform pg_advisory_xact_lock(hashtextextended(account::text,0));
    select * into receipt from public.pos_grns where id=p_id and owner=account;
    if found then
        if receipt.request_payload is distinct from payload then
            raise exception 'Receipt already posted with different details. Check GRN history.';
        end if;
        return receipt;
    end if;

    select * into supplier_record from public.pos_suppliers
        where id=p_supplier and owner=account and active for share;
    if not found then raise exception 'Select an active supplier for this shop'; end if;

    for entry in select value from jsonb_array_elements(p_lines) loop
        if jsonb_typeof(entry) is distinct from 'object' then raise exception 'Invalid receipt line'; end if;
        item_id := (entry->>'item')::uuid;
        quantity := (entry->>'qty')::numeric;
        unit_cost := (entry->>'cost')::numeric;
        if item_id is null or quantity is null or quantity not between 0.001 and 100000
            or quantity <> trunc(quantity,3)
            or (unit_cost is not null and (unit_cost not between 0 and 9999999 or unit_cost <> trunc(unit_cost,2))) then
            raise exception 'Invalid received quantity or unit cost';
        end if;
        if item_id = any(item_ids) then raise exception 'Each item can appear once per receipt'; end if;
        item_ids := array_append(item_ids,item_id);
        select * into item from public.pos_items
            where id=item_id and owner=account and tracked and active for update;
        if not found then raise exception 'An item is unavailable or is not tracked'; end if;
        output_lines := output_lines || jsonb_build_array(jsonb_build_object(
            'item',item_id,'name',item.name,'qty',quantity,'cost',unit_cost,'sale_price',item.price
        ));
    end loop;

    insert into public.pos_grns(id,owner,supplier,supplier_name,supplier_reference,lines,request_payload)
        values(p_id,account,p_supplier,supplier_record.name,ref,output_lines,payload)
        returning * into receipt;

    for entry in select value from jsonb_array_elements(output_lines) loop
        perform public.pos_adjust((entry->>'item')::uuid,(entry->>'qty')::numeric,
            'GRN-'||receipt.number||' · '||supplier_record.name||case when ref='' then '' else ' · '||ref end);
    end loop;
    return receipt;
end;
$function$;

CREATE OR REPLACE FUNCTION ns_pos_private.edit_grn(p_id uuid, p_supplier uuid, p_reference text, p_lines jsonb, p_expected jsonb)
 RETURNS pos_grns
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    account uuid := auth.uid();
    receipt public.pos_grns;
    supplier_record public.pos_suppliers;
    product public.pos_items;
    entry jsonb;
    item_id uuid;
    quantity numeric;
    cost numeric;
    prior_line jsonb;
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
        select l into prior_line from jsonb_array_elements(receipt.lines) l where l->>'item'=item_id::text;
        new_lines := new_lines||jsonb_build_array(jsonb_build_object(
            'item',item_id,'name',product.name,'qty',quantity,'cost',cost,
            'sale_price',case when prior_line is null then to_jsonb(product.price) else prior_line->'sale_price' end));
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
$function$;

create function ns_pos_private.change_grn_selling_price(
    p_grn uuid, p_item uuid, p_price numeric, p_expected_price numeric
)
returns void language plpgsql security definer set search_path to ''
as $$
declare
    account uuid := auth.uid();
begin
    if account is null or not public.pos_allowed(true) then raise exception 'Stock access required'; end if;
    if p_price is null or p_price not between 0 and 9999999 or p_price<>trunc(p_price,2) then
        raise exception 'Enter a valid selling price with up to two decimal places';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(account::text,0));
    if not exists (
        select 1 from public.pos_grns g
        cross join lateral jsonb_array_elements(g.lines) l
        where g.id=p_grn and g.owner=account and l->>'item'=p_item::text
    ) then raise exception 'This product is not on the selected GRN'; end if;
    update public.pos_items set price=p_price
    where id=p_item and owner=account and tracked and price is not distinct from p_expected_price;
    if not found then raise exception 'The product or current price changed. Refresh inventory and try again'; end if;
end;
$$;

create function public.pos_change_grn_selling_price(
    p_grn uuid, p_item uuid, p_price numeric, p_expected_price numeric
)
returns void language sql security invoker set search_path to ''
as $$ select ns_pos_private.change_grn_selling_price(p_grn,p_item,p_price,p_expected_price) $$;

revoke execute on function ns_pos_private.change_grn_selling_price(uuid,uuid,numeric,numeric),
    public.pos_change_grn_selling_price(uuid,uuid,numeric,numeric) from public, anon, authenticated;
grant execute on function ns_pos_private.change_grn_selling_price(uuid,uuid,numeric,numeric),
    public.pos_change_grn_selling_price(uuid,uuid,numeric,numeric) to authenticated;
