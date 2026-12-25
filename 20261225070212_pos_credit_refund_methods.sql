-- Record the tender and payout time on the return, which also keeps them in account backups.
-- The legacy return RPC and receipts with unverified payment history keep their existing behavior.
create function ns_pos_private.record_credit_refund(p_sale uuid, p_return uuid, p_method text)
returns jsonb language plpgsql security definer set search_path to ''
as $$
declare
    account uuid := auth.uid();
    sale public.pos_sales;
    receipt jsonb;
    position bigint;
begin
    if account is null or not public.pos_allowed() then raise exception 'POS access required'; end if;
    if p_method is null or p_method not in ('Cash','Card','Bank') then raise exception 'Select a refund method'; end if;
    perform pg_advisory_xact_lock(hashtextextended(account::text,0));
    select * into sale from public.pos_sales
    where owner=account and id=p_sale and payment='Credit' for update;
    if not found then raise exception 'Credit invoice not found'; end if;
    select entry,ord-1 into receipt,position
    from jsonb_array_elements(coalesce(sale.config->'ns_returns','[]')) with ordinality r(entry,ord)
    where entry->>'id'=p_return::text;
    if not found then raise exception 'Return not found'; end if;
    if receipt->>'refund_status'='paid' and receipt->>'refund_method'=p_method then return receipt; end if;
    if receipt->>'refund_status' is distinct from 'pending'
        or coalesce((receipt->>'cash_refund')::numeric,0)<=0 then
        raise exception 'This return does not have an unpaid refund';
    end if;
    receipt := receipt||jsonb_build_object('refund_status','paid','refund_method',p_method,'refund_paid_at',clock_timestamp());
    update public.pos_sales set config=jsonb_set(config,array['ns_returns',position::text],receipt)
    where owner=account and id=p_sale;
    return receipt;
end;
$$;

create function ns_pos_private.record_credit_return(
    p_id uuid, p_sale uuid, p_lines jsonb, p_remark text
)
returns jsonb language plpgsql security definer set search_path to ''
as $$
declare
    account uuid := auth.uid();
    sale public.pos_sales;
    receipt jsonb;
begin
    if account is null or not public.pos_allowed() then raise exception 'POS access required'; end if;
    perform pg_advisory_xact_lock(hashtextextended(account::text,0));
    select * into sale from public.pos_sales
    where owner=account and id=p_sale and payment='Credit' for update;
    if not found then raise exception 'Credit invoice not found'; end if;
    select entry into receipt
    from jsonb_array_elements(coalesce(sale.config->'ns_returns','[]')) r(entry)
    where entry->>'id'=p_id::text;
    if found then return receipt; end if;
    receipt := ns_pos_private.record_return(p_id,p_sale,p_lines,p_remark);
    if coalesce((receipt->>'cash_refund')::numeric,0)<=0 then return receipt; end if;
    receipt := receipt||jsonb_build_object('refund_status','pending');
    update public.pos_sales set config=jsonb_set(
        config,array['ns_returns',(jsonb_array_length(config->'ns_returns')-1)::text],receipt)
        where owner=account and id=p_sale;
    return receipt;
end;
$$;

create function public.pos_record_credit_return(
    p_id uuid, p_sale uuid, p_lines jsonb, p_remark text
)
returns jsonb language sql security invoker set search_path to ''
as $$ select ns_pos_private.record_credit_return(p_id,p_sale,p_lines,p_remark) $$;

create function public.pos_record_credit_refund(p_sale uuid, p_return uuid, p_method text)
returns jsonb language sql security invoker set search_path to ''
as $$ select ns_pos_private.record_credit_refund(p_sale,p_return,p_method) $$;

revoke execute on function ns_pos_private.record_credit_return(uuid,uuid,jsonb,text),
    ns_pos_private.record_credit_refund(uuid,uuid,text),
    public.pos_record_credit_return(uuid,uuid,jsonb,text),
    public.pos_record_credit_refund(uuid,uuid,text)
    from public, anon, authenticated;
grant execute on function ns_pos_private.record_credit_return(uuid,uuid,jsonb,text),
    ns_pos_private.record_credit_refund(uuid,uuid,text),
    public.pos_record_credit_return(uuid,uuid,jsonb,text),
    public.pos_record_credit_refund(uuid,uuid,text)
    to authenticated;

-- Recalculate cash-basis cost from the saved invoice, credit payments and returns.
CREATE OR REPLACE FUNCTION public.pos_cash_drawer_snapshot(p_day date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
        select s.id,s.payment,r.entry
        from public.pos_sales s cross join period
        cross join lateral jsonb_array_elements(coalesce(s.config->'ns_returns','[]')) r(entry)
        where s.owner=auth.uid() and s.payment in ('Cash','Credit') and s.created_at<period.day_end
          and (r.entry->>'created_at')::timestamptz>=period.day_start
          and (r.entry->>'created_at')::timestamptz<period.day_end
    ), date_returns as (
        select coalesce(sum((entry->>'total')::numeric) filter (where payment='Cash'),0) as cash_returns,
            coalesce(sum((entry->>'cash_refund')::numeric) filter (where payment='Credit' and entry->>'refund_status' is distinct from 'paid'),0) as credit_refunds
        from return_rows
    ), refund_payments as (
        select coalesce(sum((r.entry->>'cash_refund')::numeric),0) as cash_credit_refunds
        from public.pos_sales s cross join period
        cross join lateral jsonb_array_elements(coalesce(s.config->'ns_returns','[]')) r(entry)
        where s.owner=auth.uid() and s.payment='Credit' and s.created_at<period.day_end
          and r.entry->>'refund_status'='paid' and r.entry->>'refund_method'='Cash'
          and (r.entry->>'refund_paid_at')::timestamptz>=period.day_start
          and (r.entry->>'refund_paid_at')::timestamptz<period.day_end
    ), cost_lines as (
        select line,1 as sign from cash_sale_rows
        cross join lateral jsonb_array_elements(lines) as item(line)
        union all
        select line,-1 from return_rows
        cross join lateral jsonb_array_elements(entry->'lines') as item(line)
        where payment='Cash'
    ), cost_summary as (
        select coalesce(sum(sign*round((line->>'cost')::numeric*(line->>'qty')::numeric,2)),0) as cash_sale_cost,
            coalesce(sum(round((line->>'cost')::numeric*(line->>'qty')::numeric,2)) filter (where sign=-1),0) as cash_return_cost,
            count(*) filter (where line->>'cost' is null) as missing_cash_cost
        from cost_lines
    ), credit_invoices as (
        select s.id,s.total,s.received,s.lines,s.config
        from public.pos_sales s cross join period
        where s.owner=auth.uid() and s.payment='Credit' and s.created_at<period.day_end
          and (
            exists (
                select 1 from jsonb_array_elements(coalesce(s.config->'ns_credit_payments','[]')) p(entry)
                where p.entry->>'method'='Cash'
                  and (p.entry->>'at')::timestamptz>=period.day_start
                  and (p.entry->>'at')::timestamptz<period.day_end
            ) or exists (
                select 1 from return_rows r where r.id=s.id
            )
          )
    ), credit_events as (
        select s.id, (p.entry->>'at')::timestamptz as event_at, 0 as event_kind, p.ord,
            (p.entry->>'amount')::numeric as paid,
            case when p.entry->>'method'='Cash' then (p.entry->>'amount')::numeric else 0 end as cash_paid,
            0::numeric as refund_payable, 0::numeric as returned_value, 0::numeric as returned_cost
        from credit_invoices s
        cross join lateral jsonb_array_elements(coalesce(s.config->'ns_credit_payments','[]'))
            with ordinality p(entry,ord)
        union all
        select s.id, (r.entry->>'created_at')::timestamptz, 1, r.ord,
            0, 0, coalesce((r.entry->>'cash_refund')::numeric,0),
            (r.entry->>'total')::numeric,
            coalesce((select sum((line->>'cost')::numeric*(line->>'qty')::numeric)
                from jsonb_array_elements(r.entry->'lines') item(line)),0)
        from credit_invoices s
        cross join lateral jsonb_array_elements(coalesce(s.config->'ns_returns','[]'))
            with ordinality r(entry,ord)
    ), credit_running as (
        select e.*,
            s.total-sum(e.returned_value) over timeline as net_invoice,
            greatest(0,cost.total-sum(e.returned_cost) over timeline) as net_cost,
            coalesce(s.received,0)+sum(e.paid) over timeline as paid_to_date,
            sum(e.cash_paid) over timeline as cash_to_date,
            sum(e.refund_payable) over timeline as refund_to_date,
            cost.missing
        from credit_events e
        join credit_invoices s on s.id=e.id
        cross join period
        cross join lateral (
            select coalesce(sum((line->>'cost')::numeric*(line->>'qty')::numeric),0) as total,
                bool_or(line->>'cost' is null) as missing
            from jsonb_array_elements(s.lines) item(line)
        ) cost
        where e.event_at<period.day_end
        window timeline as (partition by e.id order by e.event_at,e.event_kind,e.ord rows unbounded preceding)
    ), credit_allocated as (
        -- Allocate the remaining invoice cost to the share collected as cash. Any refund
        -- payable reduces the retained proceeds proportionally across the collected tenders.
        -- A refund payable is a liability and is recorded in physical cash only when paid out.
        select *, case when net_invoice>0 and paid_to_date>0 then
            round(net_cost*least(1, cash_to_date*greatest(0,paid_to_date-refund_to_date)
                /(paid_to_date*net_invoice)),2) else 0 end as cash_cost
        from credit_running
    ), credit_changes as (
        select *,cash_cost-lag(cash_cost,1,0::numeric) over
            (partition by id order by event_at,event_kind,ord) as daily_cost_change
        from credit_allocated
    ), date_payments as (
        select coalesce(sum(cash_paid),0) as cash_credit_payments,
            coalesce(sum(daily_cost_change) filter (where event_kind=0),0) as credit_payment_cost,
            coalesce(sum(daily_cost_change) filter (where event_kind=1),0) as credit_return_cost_adjustment,
            count(distinct id) filter (where missing and cash_to_date>0) as credit_invoices_missing_cost
        from credit_changes cross join period
        where event_at>=period.day_start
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
        'cash_credit_refunds',cash_credit_refunds,
        'cash_in',cash_in,'cash_out',cash_out,'cash_removed_other',cash_removed_other,
        'expenses',expenses,'cost_set_aside',cost_set_aside,'cash_sale_cost',cash_sale_cost,
        'cash_return_cost',cash_return_cost,'credit_payment_cost',credit_payment_cost,
        'credit_return_cost_adjustment',credit_return_cost_adjustment,
        'net_cash_cost',cash_sale_cost+credit_payment_cost+credit_return_cost_adjustment,
        'missing_cash_cost',missing_cash_cost,'credit_invoices_missing_cost',credit_invoices_missing_cost,
        'credit_deposits',credit_deposits,'credit_refunds',credit_refunds,
        'recent',coalesce((select jsonb_agg(recent order by created_at desc) from recent),'[]')
    )
    from date_sales cross join date_returns cross join date_payments cross join refund_payments cross join movements cross join cost_summary
    where auth.uid() is not null and public.pos_allowed()
$function$;
