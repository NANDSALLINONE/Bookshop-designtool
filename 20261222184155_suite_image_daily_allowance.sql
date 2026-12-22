alter table suite_ai_private.image_attempts
    drop constraint image_attempts_attempts_check,
    add constraint image_attempts_attempts_check check (attempts between 1 and 6);

create function public.suite_image_quota(account_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
    select pg_catalog.jsonb_build_object(
        'accountRemaining', greatest(0, 6-coalesce(max(u.attempts) filter (where u.account_id = $1), 0)),
        'sharedRemaining', greatest(0, 60-coalesce(sum(u.attempts), 0)),
        'accountLimit', 6
    )
    from suite_ai_private.image_attempts as u
    where u.usage_day = (pg_catalog.now() at time zone 'UTC')::date;
$$;
revoke all on function public.suite_image_quota(uuid) from public, anon, authenticated;
grant execute on function public.suite_image_quota(uuid) to service_role;

create or replace function public.reserve_suite_image(account_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
    utc_day date := (pg_catalog.now() at time zone 'UTC')::date;
    available jsonb;
begin
    perform pg_catalog.pg_advisory_xact_lock(45109, utc_day - date '2000-01-01');
    available := public.suite_image_quota(account_id);
    if (available->>'accountRemaining')::integer <= 0 or (available->>'sharedRemaining')::integer <= 0 then
        return false;
    end if;
    insert into suite_ai_private.image_attempts as usage (usage_day, account_id, attempts)
        values (utc_day, reserve_suite_image.account_id, 1)
        on conflict on constraint image_attempts_pkey do update set attempts = usage.attempts + 1;
    delete from suite_ai_private.image_attempts where usage_day < utc_day - 7;
    return true;
end;
$$;
