create or replace function ns_pos_private.grn_editable(p_id uuid)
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
                and delta<0 and reason<>edit_reason
        ) then return false; end if;
    end loop;
    return true;
end;
$$;

