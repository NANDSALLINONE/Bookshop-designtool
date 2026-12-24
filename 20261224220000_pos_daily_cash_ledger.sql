-- Closing counts and physical cost transfers use the existing per-shop drawer log.
alter table public.pos_cash_drawer_entries
    drop constraint pos_cash_drawer_entries_kind_check,
    drop constraint pos_cash_drawer_entries_check,
    add constraint pos_cash_drawer_entries_kind_check
        check (kind in ('opening','counted','closed','cash_in','cash_out','expense','cost_set_aside')),
    add constraint pos_cash_drawer_entries_check
        check (kind in ('opening','counted','closed') or (amount>0 and btrim(note)<>''));

create or replace function public.pos_cash_drawer_snapshot(p_day date)
returns jsonb language sql stable security invoker set search_path to ''
as $$
    with period as (
        select p_day::timestamp at time zone 'Asia/Colombo' as day_start,
            (p_day+1)::timestamp at time zone 'Asia/Colombo' as day_end
    ), cash_sale_rows as (
        select s.lines from public.pos_sales s cross join period
        where s.owner=auth.uid() and s.payment='Cash'
          and s.created_at>=period.day_start and s.created_at<period.day_end
    ), date_sales as (
        select coalesce(sum(s.total) filter (where s.payment='Cash'),0) as cash_sales,
            coalesce(sum(s.received) filter (where s.payment='Credit'),0) as credit_deposits
        from public.pos_sales s cross join period
        where s.owner=auth.uid() and s.created_at>=period.day_start and s.created_at<period.day_end
    ), return_rows as (
        select s.payment,r.entry
        from public.pos_sales s cross join period
        cross join lateral jsonb_array_elements(coalesce(s.config->'ns_returns','[]')) r(entry)
        where s.owner=auth.uid() and s.payment in ('Cash','Credit') and s.created_at<period.day_end
          and (r.entry->>'created_at')::timestamptz>=period.day_start
          and (r.entry->>'created_at')::timestamptz<period.day_end
    ), date_returns as (
        select coalesce(sum((entry->>'total')::numeric) filter (where payment='Cash'),0) as cash_returns,
            coalesce(sum((entry->>'cash_refund')::numeric) filter (where payment='Credit'),0) as credit_refunds
        from return_rows
    ), cost_lines as (
        select line,1 as sign from cash_sale_rows
        cross join lateral jsonb_array_elements(lines) as item(line)
        union all
        select line,-1 from return_rows
        cross join lateral jsonb_array_elements(entry->'lines') as item(line)
        where payment='Cash'
    ), cost_summary as (
        select coalesce(sum(sign*round((line->>'cost')::numeric*(line->>'qty')::numeric,2)),0) as cash_sale_cost,
            count(*) filter (where line->>'cost' is null) as missing_cash_cost
        from cost_lines
    ), date_payments as (
        select coalesce(sum((p.entry->>'amount')::numeric),0) as cash_credit_payments
        from public.pos_sales s cross join period
        cross join lateral jsonb_array_elements(coalesce(s.config->'ns_credit_payments','[]')) p(entry)
        where s.owner=auth.uid() and s.payment='Credit' and s.created_at<period.day_end
          and p.entry->>'method'='Cash'
          and (p.entry->>'at')::timestamptz>=period.day_start and (p.entry->>'at')::timestamptz<period.day_end
    ), entries as (
        select id,kind,amount,note,created_at from public.pos_cash_drawer_entries
        where owner=auth.uid() and drawer_day=p_day
    ), previous_close as (
        select amount from public.pos_cash_drawer_entries
        where owner=auth.uid() and drawer_day=p_day-1 and kind='closed'
        order by created_at desc,id desc limit 1
    ), current_open as (
        select amount from entries where kind='opening' order by created_at desc,id desc limit 1
    ), current_close as (
        select amount,created_at from entries where kind='closed' order by created_at desc,id desc limit 1
    ), movements as (
        select coalesce(sum(amount) filter (where kind='cash_in'),0) as cash_in,
            coalesce(sum(amount) filter (where kind in ('cash_out','cost_set_aside')),0) as cash_out,
            coalesce(sum(amount) filter (where kind='cash_out'),0) as cash_removed_other,
            coalesce(sum(amount) filter (where kind='cost_set_aside'),0) as cost_set_aside,
            coalesce(sum(amount) filter (where kind='expense'),0) as expenses
        from entries
    ), recent as (
        select kind,amount,note,created_at from entries where kind in ('cash_in','cash_out','expense','cost_set_aside')
        order by created_at desc,id desc limit 25
    )
    select jsonb_build_object(
        'opening',coalesce((select amount from current_open),(select amount from previous_close)),
        'opening_carried_from',case when not exists(select 1 from current_open)
            and exists(select 1 from previous_close) then p_day-1 end,
        'counted',(select amount from entries where kind in ('counted','closed') order by created_at desc,id desc limit 1),
        'closed_balance',(select amount from current_close),
        'closed_at',(select created_at from current_close),
        'cash_sales',cash_sales,'cash_returns',cash_returns,'cash_credit_payments',cash_credit_payments,
        'cash_in',cash_in,'cash_out',cash_out,'cash_removed_other',cash_removed_other,
        'expenses',expenses,'cost_set_aside',cost_set_aside,'cash_sale_cost',cash_sale_cost,
        'missing_cash_cost',missing_cash_cost,
        'credit_deposits',credit_deposits,'credit_refunds',credit_refunds,
        'recent',coalesce((select jsonb_agg(recent order by created_at desc) from recent),'[]')
    )
    from date_sales cross join date_returns cross join date_payments cross join movements cross join cost_summary
    where auth.uid() is not null and public.pos_allowed()
$$;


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
                'pos_sales','pos_movements','pos_suppliers','pos_grns','pos_cash_drawer_entries')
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

        insert into public.pos_cash_drawer_entries(id,owner,drawer_day,kind,amount,note,created_at)
        select e.id,account,e.drawer_day,e.kind,e.amount,e.note,e.created_at
        from jsonb_populate_recordset(null::public.pos_cash_drawer_entries,archived->'pos_cash_drawer_entries') e
        where e.id is not null and e.drawer_day is not null and e.created_at is not null
          and e.kind in ('opening','counted','closed','cash_in','cash_out','expense','cost_set_aside')
          and e.amount between 0 and 1000000000 and e.amount=round(e.amount,2)
          and length(e.note)<=300
          and (e.kind in ('opening','counted','closed') or (e.amount>0 and btrim(e.note)<>''))
        on conflict do nothing;
        get diagnostics count_added=row_count;
        report:=report||jsonb_build_object('pos_cash_drawer_entries',count_added);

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
