create table public.suite_lankaqr_settings (
    id smallint primary key check (id = 1),
    merchant_name text not null check (char_length(btrim(merchant_name)) between 2 and 100),
    qr_image text not null check (
        length(qr_image) <= 1000100 and qr_image ~ '^data:image/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$'
    ),
    enabled boolean not null default false
);
alter table public.suite_lankaqr_settings enable row level security;
revoke all on public.suite_lankaqr_settings from public, anon, authenticated;
grant select, insert, update on public.suite_lankaqr_settings to authenticated;
create policy suite_lankaqr_settings_read on public.suite_lankaqr_settings
    for select to authenticated using (
        exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.active and (enabled or p.role = 'admin'))
    );
create policy suite_lankaqr_settings_insert on public.suite_lankaqr_settings
    for insert to authenticated with check (
        exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.active and p.role = 'admin')
    );
create policy suite_lankaqr_settings_update on public.suite_lankaqr_settings
    for update to authenticated using (
        exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.active and p.role = 'admin')
    ) with check (
        exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.active and p.role = 'admin')
    );

create table public.suite_lankaqr_orders (
    id uuid primary key default gen_random_uuid(),
    user_id uuid default auth.uid() references public.profiles(id) on delete set null,
    plan text not null check (plan in ('studio','counter','business')),
    amount_lkr integer generated always as
        (case plan when 'studio' then 790 when 'counter' then 1490 when 'business' then 2490 end) stored not null,
    transaction_reference text not null check (transaction_reference ~ '^[A-Z0-9][A-Z0-9 -]{3,62}[A-Z0-9]$'),
    status text not null default 'pending' check (status in ('pending','verified','rejected')),
    created_at timestamptz not null default now(),
    reviewed_at timestamptz,
    reviewed_by uuid,
    constraint suite_lankaqr_review_consistent check (
        (status = 'pending' and reviewed_at is null and reviewed_by is null)
        or (status in ('verified','rejected') and reviewed_at is not null and reviewed_by is not null)
    )
);
create index suite_lankaqr_orders_account_created on public.suite_lankaqr_orders (user_id, created_at desc);
create index suite_lankaqr_orders_status_created on public.suite_lankaqr_orders (status, created_at desc);
create unique index suite_lankaqr_no_double_verification on public.suite_lankaqr_orders
    ((replace(replace(transaction_reference,' ',''),'-',''))) where status = 'verified';
create unique index suite_lankaqr_no_duplicate_pending on public.suite_lankaqr_orders
    (user_id,(replace(replace(transaction_reference,' ',''),'-',''))) where status = 'pending';
alter table public.suite_lankaqr_orders enable row level security;
revoke all on public.suite_lankaqr_orders from public, anon, authenticated;
grant select on public.suite_lankaqr_orders to authenticated;
grant insert (plan, transaction_reference) on public.suite_lankaqr_orders to authenticated;
grant update (status, reviewed_at, reviewed_by) on public.suite_lankaqr_orders to authenticated;
create policy suite_lankaqr_orders_read on public.suite_lankaqr_orders
    for select to authenticated using (
        exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.active
                and (p.role = 'admin' or user_id = p.id))
    );
create policy suite_lankaqr_orders_submit on public.suite_lankaqr_orders
    for insert to authenticated with check (
        user_id = (select auth.uid())
        and status = 'pending'
        and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.active)
        and exists (select 1 from public.suite_lankaqr_settings s where s.id = 1 and s.enabled)
    );
create policy suite_lankaqr_orders_review on public.suite_lankaqr_orders
    for update to authenticated using (
        status = 'pending'
        and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.active and p.role = 'admin')
    ) with check (
        status in ('verified','rejected') and reviewed_by = (select auth.uid())
        and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.active and p.role = 'admin')
    );
