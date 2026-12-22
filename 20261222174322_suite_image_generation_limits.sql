create schema if not exists suite_ai_private;
revoke all on schema suite_ai_private from public, anon, authenticated;
grant usage on schema suite_ai_private to service_role;

create table suite_ai_private.image_attempts (
    usage_day date not null,
    account_id uuid not null references auth.users(id) on delete cascade,
    attempts smallint not null check (attempts between 1 and 3),
    primary key (usage_day, account_id)
);
alter table suite_ai_private.image_attempts enable row level security;
revoke all on suite_ai_private.image_attempts from public, anon, authenticated;
grant select, insert, update, delete on suite_ai_private.image_attempts to service_role;

create function public.reserve_suite_image(account_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
    utc_day date := (pg_catalog.now() at time zone 'UTC')::date;
    daily_total integer;
    member_total integer;
begin
    perform pg_catalog.pg_advisory_xact_lock(45109, utc_day - date '2000-01-01');
    select coalesce(sum(usage.attempts), 0),
           coalesce(max(usage.attempts) filter (where usage.account_id = reserve_suite_image.account_id), 0)
    into daily_total, member_total
    from suite_ai_private.image_attempts as usage where usage.usage_day = utc_day;
    if daily_total >= 30 or member_total >= 3 then
        return false;
    end if;
    insert into suite_ai_private.image_attempts as usage (usage_day, account_id, attempts)
        values (utc_day, reserve_suite_image.account_id, 1)
        on conflict on constraint image_attempts_pkey do update set attempts = usage.attempts + 1;
    delete from suite_ai_private.image_attempts where usage_day < utc_day - 7;
    return true;
end;
$$;
revoke all on function public.reserve_suite_image(uuid) from public, anon, authenticated;
grant execute on function public.reserve_suite_image(uuid) to service_role;
