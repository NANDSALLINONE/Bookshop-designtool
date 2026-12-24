create or replace function public.pos_checkout(
    p_id uuid, p_lines jsonb, p_discount numeric, p_payment text,
    p_received numeric, p_customer text
)
returns public.pos_sales
language plpgsql security definer
set search_path to 'public'
as $function$
declare
    l jsonb;
    i pos_items;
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
    result pos_sales;
    out_lines jsonb := '[]';
    cfg jsonb;
begin
    if not pos_allowed() then raise exception 'Access denied'; end if;
    perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
    select * into result from pos_sales where id=p_id and owner=auth.uid();
    if found then return result; end if;

    if jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines) not between 1 and 500 then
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
            select * into i from pos_items where id=(l->>'id')::uuid and owner=auth.uid() and active for update;
            if not found then raise exception 'Item unavailable'; end if;
            nm := i.name;
            sold_item := i.id;
            unit_cost_snapshot := i.unit_cost;
            if i.tracked and pos_allowed(true) then
                update pos_items set qty=qty-q where id=i.id and qty>=q;
                if not found then raise exception 'Insufficient stock: %',nm; end if;
                stock_deducted := true;
                insert into pos_movements(owner,item,delta,reason) values(auth.uid(),i.id,-q,'Sale '||p_id);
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
    if p_discount is null or p_discount<0 or p_discount>tot or p_payment not in ('Cash','Card','Bank')
       or p_received is null or p_received<tot-p_discount then
        raise exception 'Invalid payment';
    end if;
    select config into cfg from pos_settings where owner=auth.uid();
    insert into pos_sales(id,owner,lines,total,discount,payment,received,customer,config)
        values(p_id,auth.uid(),out_lines,tot-p_discount,p_discount,p_payment,p_received,coalesce(p_customer,''),
            (coalesce(cfg,'{}') - 'ns_returns' - 'ns_bill_details'))
        returning * into result;
    return result;
end;
$function$;
