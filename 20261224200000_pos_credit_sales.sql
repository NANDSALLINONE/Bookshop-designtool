create or replace function ns_pos_private.checkout_sale(
    p_id uuid, p_lines jsonb, p_discount numeric, p_payment text,
    p_received numeric, p_customer text, p_phone text, p_warranty text, p_remark text
)
returns public.pos_sales
language plpgsql security definer
set search_path to ''
as $function$
declare
    l jsonb;
    i public.pos_items;
    q numeric;
    pr numeric;
    per_unit_discount numeric;
    discount_rate numeric;
    line_gross numeric;
    line_amount numeric;
    line_data jsonb;
    nm text;
    unit_cost_snapshot numeric;
    sold_item uuid;
    stock_deducted boolean;
    tot numeric := 0;
    result public.pos_sales;
    out_lines jsonb := '[]';
    cfg jsonb;
    contact text := btrim(coalesce(p_phone,''));
    digits text;
    details jsonb;
begin
    if auth.uid() is null or not public.pos_allowed() then raise exception 'Access denied'; end if;
    perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
    select * into result from public.pos_sales where id=p_id and owner=auth.uid();
    if found then return result; end if;
    if length(coalesce(p_customer,''))>200 or length(coalesce(p_warranty,''))>1000
       or length(coalesce(p_remark,''))>1000 then
        raise exception 'Customer name, warranty or remarks are too long';
    end if;
    if contact<>'' then
        if length(contact)>40 or contact !~ '^\+?[0-9 ()-]+$' then
            raise exception 'Enter a valid Sri Lankan contact number';
        end if;
        digits := regexp_replace(contact,'[^0-9]','','g');
        if digits ~ '^0[1-9][0-9]{8}$' and contact not like '+%' then
            contact := '94'||substr(digits,2);
        elsif digits ~ '^94[1-9][0-9]{8}$' then
            contact := digits;
        else
            raise exception 'Enter a 10-digit Sri Lankan number or a +94 number';
        end if;
    end if;
    if p_payment='Credit' and (btrim(coalesce(p_customer,''))='' or contact='') then
        raise exception 'Customer name and contact number are required for credit';
    end if;
    details := jsonb_strip_nulls(jsonb_build_object('warranty',nullif(btrim(p_warranty),''),
        'remark',nullif(btrim(p_remark),'')));


    if jsonb_typeof(p_lines) is distinct from 'array' then
        raise exception 'Invalid bill';
    end if;
    if jsonb_array_length(p_lines) not between 1 and 500 then
        raise exception 'Invalid bill';
    end if;
    for l in select value from jsonb_array_elements(p_lines) loop
        unit_cost_snapshot := null;
        sold_item := null;
        stock_deducted := false;
        q := (l->>'qty')::numeric;
        pr := (l->>'price')::numeric;
        nm := l->>'name';
        if q is null or pr is null or q<=0 or q>100000 or pr<0 or pr>10000000
           or nm is null or trim(nm)='' then
            raise exception 'Invalid line';
        end if;
        per_unit_discount := coalesce((l->>'discount_per_unit')::numeric,0);
        if per_unit_discount not between 0 and pr or per_unit_discount<>round(per_unit_discount,2) then
            raise exception 'Invalid discount per unit for %',nm;
        end if;
        discount_rate := (l->>'discount_percent')::numeric;
        if discount_rate is not null and
           (discount_rate not between 0 and 100 or discount_rate<>round(discount_rate,2) or per_unit_discount<>0) then
            raise exception 'Invalid percentage discount for %',nm;
        end if;
        if nullif(l->>'id','') is not null then
            select * into i from public.pos_items where id=(l->>'id')::uuid and owner=auth.uid() and active for update;
            if not found then raise exception 'Item unavailable'; end if;
            nm := i.name;
            sold_item := i.id;
            unit_cost_snapshot := i.unit_cost;
            if i.tracked and public.pos_allowed(true) then
                update public.pos_items set qty=qty-q where id=i.id and qty>=q;
                if not found then raise exception 'Insufficient stock: %',nm; end if;
                stock_deducted := true;
                insert into public.pos_movements(owner,item,delta,reason) values(auth.uid(),i.id,-q,'Sale '||p_id);
            end if;
        end if;

        line_gross := round(q*pr,2);
        line_amount := case when discount_rate is not null
            then line_gross-round(q*pr*discount_rate/100,2)
            else round(q*(pr-per_unit_discount),2)
        end;
        tot := tot+line_amount;
        line_data := jsonb_build_object('name',nm,'qty',q,'price',pr,'amount',line_amount,
            'cost',unit_cost_snapshot,'item',sold_item,'stock_deducted',stock_deducted);
        if discount_rate>0 then
            line_data := line_data||jsonb_build_object('discount_percent',discount_rate,
                'discount_amount',line_gross-line_amount);
        elsif per_unit_discount>0 then
            line_data := line_data||jsonb_build_object('discount_per_unit',per_unit_discount,
                'discount_amount',line_gross-line_amount);
        end if;
        out_lines := out_lines||jsonb_build_array(line_data);
    end loop;
    if p_discount is null or p_discount<0 or p_discount>tot or p_payment is null
       or p_payment not in ('Cash','Card','Bank','Credit')
       or p_received is null or p_received::text in ('NaN','Infinity','-Infinity') then
        raise exception 'Invalid payment';
    end if;
    if p_payment='Credit' then
        if p_received<0 or p_received<>round(p_received,2) or p_received>=tot-p_discount then
            raise exception 'Credit requires a positive unpaid balance';
        end if;
    elsif p_received<tot-p_discount then
        raise exception 'Invalid payment';
    end if;
    select config into cfg from public.pos_settings where owner=auth.uid();
    cfg := coalesce(cfg,'{}')-'ns_returns'-'ns_bill_details'-'ns_credit_payments'-'ns_customer_phone';
    if details<>'{}'::jsonb then cfg := cfg||jsonb_build_object('ns_bill_details',details); end if;
    if contact<>'' then cfg := cfg||jsonb_build_object('ns_customer_phone',contact); end if;
    insert into public.pos_sales(id,owner,lines,total,discount,payment,received,customer,config)
        values(p_id,auth.uid(),out_lines,tot-p_discount,p_discount,p_payment,p_received,btrim(coalesce(p_customer,'')),cfg)
        returning * into result;
    return result;
end;
$function$;

-- Keep the existing checkout RPC compatible with installed and cached clients.
create or replace function public.pos_checkout(
    p_id uuid, p_lines jsonb, p_discount numeric, p_payment text, p_received numeric, p_customer text
)
returns public.pos_sales language sql security definer set search_path to ''
as $$
    select ns_pos_private.checkout_sale(p_id,p_lines,p_discount,p_payment,p_received,p_customer,null,null,null)
$$;

create function public.pos_checkout_with_contact(
    p_id uuid, p_lines jsonb, p_discount numeric, p_payment text, p_received numeric,
    p_customer text, p_phone text, p_warranty text, p_remark text
)
returns public.pos_sales language sql set search_path to ''
as $$
    select ns_pos_private.checkout_sale(p_id,p_lines,p_discount,p_payment,p_received,p_customer,p_phone,p_warranty,p_remark)
$$;

create function ns_pos_private.credit_balance(sale public.pos_sales)
returns numeric language sql immutable set search_path to ''
as $$
    select greatest(0, (sale).total-coalesce((sale).received,0)
        - coalesce((select sum((entry->>'amount')::numeric)
            from jsonb_array_elements(coalesce((sale).config->'ns_credit_payments','[]')) entry),0)
        - coalesce((select sum((entry->>'credit_applied')::numeric)
            from jsonb_array_elements(coalesce((sale).config->'ns_returns','[]')) entry),0))
$$;

-- Payments are saved on the invoice so existing account backups keep the ledger.
create function ns_pos_private.record_credit_payment(
    p_sale uuid, p_payment_id uuid, p_amount numeric, p_method text, p_note text
)
returns public.pos_sales language plpgsql security definer set search_path to ''
as $$
declare
    account uuid := auth.uid();
    sale public.pos_sales;
    payments jsonb;
begin
    if account is null or not public.pos_allowed() then raise exception 'POS access required'; end if;
    if p_payment_id is null or p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity')
       or p_amount<=0 or p_amount<>round(p_amount,2) or p_method is null
       or p_method not in ('Cash','Card','Bank') or length(coalesce(p_note,''))>500 then
        raise exception 'Invalid credit payment';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(account::text,0));
    select * into sale from public.pos_sales where id=p_sale and owner=account and payment='Credit' for update;
    if not found then raise exception 'Credit invoice not found'; end if;
    payments := coalesce(sale.config->'ns_credit_payments','[]');
    if exists(select 1 from jsonb_array_elements(payments) entry where entry->>'id'=p_payment_id::text) then
        return sale;
    end if;
    if p_amount>ns_pos_private.credit_balance(sale) then raise exception 'Payment exceeds the outstanding balance'; end if;
    update public.pos_sales set config=jsonb_set(config,'{ns_credit_payments}',
        payments||jsonb_build_array(jsonb_build_object('id',p_payment_id,'amount',p_amount,'method',p_method,
            'at',clock_timestamp(),'note',btrim(coalesce(p_note,'')))),true)
    where id=p_sale and owner=account returning * into sale;
    return sale;
end;
$$;

create function public.pos_record_credit_payment(
    p_sale uuid, p_payment_id uuid, p_amount numeric, p_method text, p_note text
)
returns public.pos_sales language sql set search_path to ''
as $$
    select ns_pos_private.record_credit_payment(p_sale,p_payment_id,p_amount,p_method,p_note)
$$;

revoke execute on function ns_pos_private.credit_balance(public.pos_sales) from public, anon, authenticated;
revoke execute on function ns_pos_private.checkout_sale(uuid,jsonb,numeric,text,numeric,text,text,text,text),
    ns_pos_private.record_credit_payment(uuid,uuid,numeric,text,text),
    public.pos_checkout_with_contact(uuid,jsonb,numeric,text,numeric,text,text,text,text),
    public.pos_record_credit_payment(uuid,uuid,numeric,text,text) from public, anon;
grant execute on function ns_pos_private.checkout_sale(uuid,jsonb,numeric,text,numeric,text,text,text,text),
    ns_pos_private.record_credit_payment(uuid,uuid,numeric,text,text),
    public.pos_checkout_with_contact(uuid,jsonb,numeric,text,numeric,text,text,text,text),
    public.pos_record_credit_payment(uuid,uuid,numeric,text,text) to authenticated;

CREATE OR REPLACE FUNCTION ns_pos_private.record_return(p_id uuid, p_sale uuid, p_lines jsonb, p_remark text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    credit_applied numeric;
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
    if sale.payment='Credit' then
        credit_applied := least(refund_total,ns_pos_private.credit_balance(sale));
        result := result||jsonb_build_object('credit_applied',credit_applied,'cash_refund',refund_total-credit_applied);
    end if;
    update public.pos_sales set config=jsonb_set(config,'{ns_returns}',prior||jsonb_build_array(result),true)
        where id=p_sale and owner=account;
    return result;
end;
$function$;

-- Restore credit invoices alongside existing invoices without changing their IDs.
CREATE OR REPLACE FUNCTION ns_pos_private.restore_account_backup(p_backup jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
    account uuid := auth.uid();
    admin boolean;
    design_access boolean;
    pos_access boolean;
    stock_access boolean;
    products text[];
    archived jsonb;
    source record;
    count_added integer;
    report jsonb := '{}'::jsonb;
begin
    if account is null then raise exception 'Sign in before restoring a backup.'; end if;
    select p.role='admin', p.products, coalesce(a.design,true)
      into admin,products,design_access from public.profiles p
      left join public.suite_access a on a.user_id=p.id
      where p.id=account and p.active;
    if not found then raise exception 'This account cannot restore backups.'; end if;
    design_access := admin or design_access;
    if coalesce(array_length(products,1),0)=0 then products:=array['name_sticker'];end if;
    pos_access := public.pos_allowed();
    stock_access := public.pos_allowed(true);
    if p_backup->>'format' is distinct from 'ns-business-suite-account-backup'
        or p_backup->>'version' is distinct from '1'
        or p_backup->>'account' is distinct from account::text
        or jsonb_typeof(p_backup->'tables') is distinct from 'object' then
        raise exception 'Select a Business Suite backup for the current account.';
    end if;
    archived := p_backup->'tables';
    -- Validate archive row ownership before any writes.
    for source in select key,value from jsonb_each(archived) loop
        if source.key not in ('personal_projects','designs','business_logos','pos_settings','pos_items',
                'pos_sales','pos_movements','pos_suppliers','pos_grns')
            or jsonb_typeof(source.value) <> 'array' then
            raise exception 'Unsupported backup section: %',source.key;
        end if;
        if exists(select 1 from jsonb_array_elements(source.value) as row_data(v)
            where jsonb_typeof(v) <> 'object'
            or v->>(case when source.key='business_logos' then 'user_id' else 'owner' end) is distinct from account::text) then
            raise exception 'A backup record belongs to another account.';
        end if;
        report := report || jsonb_build_object(source.key,0);
    end loop;
    -- Serialize with receipt posting and checkout for this account.
    perform pg_advisory_xact_lock(hashtextextended(account::text,0));

    if design_access then
        -- Only restore identity values already allocated by this database.
        insert into public.designs(id,owner,name,config,active,created_at,product,is_public) overriding system value
        select d.id,account,d.name,d.config,d.active,d.created_at,d.product,false
        from jsonb_populate_recordset(null::public.designs,archived->'designs') d
        where d.id between 1 and pg_sequence_last_value(pg_get_serial_sequence('public.designs','id')::regclass)
            and (admin or d.product=any(products)) and jsonb_typeof(d.config)='object'
        on conflict do nothing;
        get diagnostics count_added=row_count;
        report:=report||jsonb_build_object('designs',count_added);

        insert into public.personal_projects(id,owner,name,product,payload,updated_at)
        select p.id,account,p.name,p.product,p.payload,p.updated_at
        from jsonb_populate_recordset(null::public.personal_projects,archived->'personal_projects') p
        where (admin or p.product='cv' or p.product=any(products))
          and jsonb_typeof(p.payload)='object'
        on conflict do nothing;
        get diagnostics count_added=row_count;
        report:=report||jsonb_build_object('personal_projects',count_added);
    end if;
    if admin then
        insert into public.business_logos(user_id,image)
        select account,b.image
        from jsonb_populate_recordset(null::public.business_logos,archived->'business_logos') b
        where b.image ~ '^data:image/png;base64,[A-Za-z0-9+/=]+$'
        on conflict do nothing;
        get diagnostics count_added=row_count;
        report:=report||jsonb_build_object('business_logos',count_added);
    end if;
    if pos_access then
        insert into public.pos_settings(owner,config)
        select account,s.config
        from jsonb_populate_recordset(null::public.pos_settings,archived->'pos_settings') s
        where jsonb_typeof(s.config)='object'
        on conflict do nothing;
        get diagnostics count_added=row_count;
        report:=report||jsonb_build_object('pos_settings',count_added);

        insert into public.pos_items(id,owner,name,barcode,category,price,tracked,qty,active,unit_cost)
        select i.id,account,i.name,i.barcode,i.category,i.price,i.tracked,
            case when i.tracked then i.qty else 0 end,i.active,i.unit_cost
        from jsonb_populate_recordset(null::public.pos_items,archived->'pos_items') i
        where stock_access or not i.tracked
        on conflict do nothing;
        get diagnostics count_added=row_count;
        report:=report||jsonb_build_object('pos_items',count_added);

        insert into public.pos_sales(id,owner,number,created_at,lines,total,discount,payment,received,customer,config) overriding system value
        select s.id,account,s.number,s.created_at,s.lines,s.total,s.discount,s.payment,s.received,s.customer,s.config
        from jsonb_populate_recordset(null::public.pos_sales,archived->'pos_sales') s
        where s.number between 1 and pg_sequence_last_value(pg_get_serial_sequence('public.pos_sales','number')::regclass)
          and s.total>=0 and s.discount>=0
          and ((s.payment in ('Cash','Bank','Card') and s.received>=s.total)
               or (s.payment='Credit' and s.received>=0 and s.received<s.total
                   and btrim(coalesce(s.customer,''))<>''
                   and (s.config->>'ns_customer_phone') ~ '^94[1-9][0-9]{8}$'
                   and jsonb_typeof(coalesce(s.config->'ns_credit_payments','[]'))='array'))
          and jsonb_typeof(s.lines)='array' and jsonb_typeof(s.config)='object'
          and not exists(select 1 from public.pos_sales existing where existing.number=s.number)
        on conflict do nothing;
        get diagnostics count_added=row_count;
        report:=report||jsonb_build_object('pos_sales',count_added);
    end if;
    if stock_access then
        insert into public.pos_suppliers(id,owner,name,contact,active)
        select s.id,account,s.name,s.contact,s.active
        from jsonb_populate_recordset(null::public.pos_suppliers,archived->'pos_suppliers') s
        on conflict do nothing;
        get diagnostics count_added=row_count;
        report:=report||jsonb_build_object('pos_suppliers',count_added);

        insert into public.pos_movements(id,owner,item,delta,reason,created_at) overriding system value
        select m.id,account,m.item,m.delta,m.reason,m.created_at
        from jsonb_populate_recordset(null::public.pos_movements,archived->'pos_movements') m
        join public.pos_items i on i.id=m.item and i.owner=account
        where m.id between 1 and pg_sequence_last_value(pg_get_serial_sequence('public.pos_movements','id')::regclass)
        on conflict do nothing;
        get diagnostics count_added=row_count;
        report:=report||jsonb_build_object('pos_movements',count_added);

        insert into public.pos_grns(id,owner,number,supplier,supplier_name,supplier_reference,received_at,lines,request_payload) overriding system value
        select g.id,account,g.number,g.supplier,g.supplier_name,g.supplier_reference,g.received_at,g.lines,g.request_payload
        from jsonb_populate_recordset(null::public.pos_grns,archived->'pos_grns') g
        join public.pos_suppliers s on s.id=g.supplier and s.owner=account
        where g.number between 1 and pg_sequence_last_value(pg_get_serial_sequence('public.pos_grns','number')::regclass)
          and jsonb_typeof(g.lines)='array' and jsonb_typeof(g.request_payload)='object'
          and not exists(select 1 from public.pos_grns existing where existing.number=g.number)
        on conflict do nothing;
        get diagnostics count_added=row_count;
        report:=report||jsonb_build_object('pos_grns',count_added);
    end if;
    return report;
end;
$function$;
