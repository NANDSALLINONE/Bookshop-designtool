alter table public.profiles
    add column access_until timestamptz,
    add column subscription_plan text check (subscription_plan in ('studio','counter','business')),
    add column subscription_cancelled_at timestamptz,
    add column access_hold boolean not null default false;

-- Existing active accounts retain their current access until intentionally put on a term.
create or replace function public.is_active()
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists (
        select 1 from public.profiles
        where id = (select auth.uid()) and active and not access_hold
          and (role = 'admin' or access_until is null or access_until > now())
    )
$$;

create or replace function public.pos_allowed(stock_only boolean default false)
returns boolean language sql stable security definer set search_path = ''
as $$
    select public.is_active() and exists (
        select 1 from public.profiles p left join public.suite_access a on a.user_id = p.id
        where p.id = (select auth.uid())
          and (p.role = 'admin' or a.pos = 'stock' or (not stock_only and a.pos = 'basic'))
    )
$$;

alter policy own_projects on public.personal_projects
    using (owner = (select auth.uid()) and (select public.is_active()))
    with check (owner = (select auth.uid()) and (select public.is_active()));

alter policy educational_shared_pictures_read on public.educational_shared_pictures
    using ((select public.is_active()));

-- Signed-in customers can pay and see their payment history before activation or after expiry.
alter policy suite_lankaqr_settings_read on public.suite_lankaqr_settings
    using ((select public.is_admin()) or (
        enabled and exists (
            select 1 from public.profiles p where p.id = (select auth.uid()) and not p.access_hold
        )
    ));

alter policy suite_lankaqr_orders_read on public.suite_lankaqr_orders
    using (user_id = (select auth.uid()) or (select public.is_admin()));

alter policy suite_lankaqr_orders_submit on public.suite_lankaqr_orders
    with check (
        user_id = (select auth.uid()) and status = 'pending'
        and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and not p.access_hold)
        and exists (select 1 from public.suite_lankaqr_settings s where s.id = 1 and s.enabled)
    );

create schema if not exists suite_subscription_private;
revoke all on schema suite_subscription_private from public, anon, authenticated;
grant usage on schema suite_subscription_private to authenticated;

create function suite_subscription_private.grant_access(
    target uuid, days integer, plan text default null, from_payment boolean default false
)
returns timestamptz language plpgsql security definer set search_path = ''
as $$
declare
    account public.profiles%rowtype;
    end_date timestamptz;
begin
    if (select auth.uid()) is null or not public.is_admin() then
        raise exception 'Administrator access required' using errcode = '42501';
    end if;
    if days is null or days not between 1 and 3660
       or (plan is not null and plan not in ('studio','counter','business'))
       or (from_payment and plan is null) then
        raise exception 'Choose a valid access period and plan' using errcode = '22023';
    end if;
    select * into account from public.profiles where id = target for update;
    if not found or account.role is distinct from 'user' then
        raise exception 'Choose a customer account';
    end if;
    if from_payment and account.access_hold then
        raise exception 'This account is suspended. Resolve its access before verifying payment.';
    end if;
    end_date := greatest(now(), account.access_until) + make_interval(days => days);
    update public.profiles
    set active = true, access_hold = false, access_until = end_date,
        subscription_plan = coalesce(plan, account.subscription_plan),
        subscription_cancelled_at = case when from_payment then null else account.subscription_cancelled_at end,
        products = case when plan is not null then array['name_sticker','cover','shapes'] else account.products end
    where id = target;
    if plan is not null then
        insert into public.suite_access (user_id, design, pos)
        values (target, true, case plan when 'business' then 'stock' when 'counter' then 'basic' else 'none' end)
        on conflict (user_id) do update set design = excluded.design, pos = excluded.pos;
    end if;
    return end_date;
end;
$$;
revoke all on function suite_subscription_private.grant_access(uuid,integer,text,boolean) from public, anon, authenticated;

create function suite_subscription_private.admin_grant(target uuid, days integer, plan text)
returns timestamptz language sql security definer set search_path = ''
as $$ select suite_subscription_private.grant_access(target, days, plan, false) $$;
revoke all on function suite_subscription_private.admin_grant(uuid,integer,text) from public, anon, authenticated;
grant execute on function suite_subscription_private.admin_grant(uuid,integer,text) to authenticated;

create function public.suite_grant_access(target uuid, days integer, plan text default null)
returns timestamptz language sql security invoker set search_path = ''
as $$ select suite_subscription_private.admin_grant(target, days, plan) $$;
revoke all on function public.suite_grant_access(uuid,integer,text) from public, anon, authenticated;
grant execute on function public.suite_grant_access(uuid,integer,text) to authenticated;

create function suite_subscription_private.cancel_renewal()
returns timestamptz language plpgsql security definer set search_path = ''
as $$
declare end_date timestamptz;
begin
    update public.profiles
    set subscription_cancelled_at = coalesce(subscription_cancelled_at, now())
    where id = (select auth.uid()) and role = 'user'
      and subscription_plan is not null and access_until > now()
    returning access_until into end_date;
    if not found then raise exception 'No current subscription to cancel'; end if;
    return end_date;
end;
$$;
revoke all on function suite_subscription_private.cancel_renewal() from public, anon, authenticated;
grant execute on function suite_subscription_private.cancel_renewal() to authenticated;

create function public.suite_cancel_renewal()
returns timestamptz language sql security invoker set search_path = ''
as $$ select suite_subscription_private.cancel_renewal() $$;
revoke all on function public.suite_cancel_renewal() from public, anon, authenticated;
grant execute on function public.suite_cancel_renewal() to authenticated;

create function suite_subscription_private.activate_verified_qr()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
    perform suite_subscription_private.grant_access(new.user_id, 30, new.plan, true);
    return new;
end;
$$;
revoke all on function suite_subscription_private.activate_verified_qr() from public, anon, authenticated;
create trigger suite_activate_verified_qr
after update of status on public.suite_lankaqr_orders
for each row when (old.status = 'pending' and new.status = 'verified')
execute function suite_subscription_private.activate_verified_qr();
