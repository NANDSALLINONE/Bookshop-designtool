-- Shared Educational Pictures for active Suite accounts.
create table public.educational_shared_pictures (
    id uuid primary key,
    created_by uuid default auth.uid() references public.profiles(id) on delete set null,
    created_at timestamptz not null default now(),
    title_si text not null check (char_length(btrim(title_si)) between 1 and 64),
    title_en text not null check (char_length(btrim(title_en)) between 1 and 64),
    title_ta text not null check (char_length(btrim(title_ta)) between 1 and 64),
    category text not null check (char_length(btrim(category)) between 1 and 55),
    subject text check (subject is null or char_length(btrim(subject)) between 1 and 55),
    grades smallint[] not null check (
        cardinality(grades) between 1 and 11
        and array_ndims(grades) = 1
        and array_position(grades, null) is null
        and grades <@ array[1,2,3,4,5,6,7,8,9,10,11]::smallint[]
    ),
    photo bytea not null check (
        octet_length(photo) between 4 and 1500000 and substring(photo from 1 for 3) = decode('ffd8ff','hex')
    ),
    thumbnail bytea not null check (
        octet_length(thumbnail) between 4 and 120000 and substring(thumbnail from 1 for 3) = decode('ffd8ff','hex')
    )
);

create index educational_shared_pictures_created_idx
    on public.educational_shared_pictures (created_at desc,id desc);
create index educational_shared_pictures_creator_idx
    on public.educational_shared_pictures (created_by);

alter table public.educational_shared_pictures enable row level security;
revoke all on public.educational_shared_pictures from public, anon, authenticated;
grant select (id,created_at,title_si,title_en,title_ta,category,subject,grades,photo,thumbnail)
    on public.educational_shared_pictures to authenticated;
grant insert (id,title_si,title_en,title_ta,category,subject,grades,photo,thumbnail)
    on public.educational_shared_pictures to authenticated;

create policy educational_shared_pictures_read on public.educational_shared_pictures
    for select to authenticated
    using (exists (
        select 1 from public.profiles
        where id = (select auth.uid()) and active is true
    ));

create policy educational_shared_pictures_publish on public.educational_shared_pictures
    for insert to authenticated
    with check (
        created_by = (select auth.uid()) and exists (
            select 1 from public.profiles
            where id = (select auth.uid()) and active is true and role = 'admin'
        )
    );

-- Store both renditions and their metadata in a single transaction.
-- Invoker privileges and RLS still apply to requests made through this RPC.
create function public.publish_educational_picture(
    p_id uuid, p_title_si text, p_title_en text, p_title_ta text, p_category text,
    p_subject text, p_grades smallint[], p_photo text, p_thumbnail text
) returns void
language sql security invoker set search_path = ''
as $$
    insert into public.educational_shared_pictures (
        id, title_si, title_en, title_ta, category, subject, grades, photo, thumbnail
    ) values (
        p_id, btrim(p_title_si), btrim(p_title_en), btrim(p_title_ta),
        btrim(p_category), nullif(btrim(p_subject), ''), p_grades,
        decode(p_photo, 'base64'), decode(p_thumbnail, 'base64')
    );
$$;
revoke all on function public.publish_educational_picture(uuid,text,text,text,text,text,smallint[],text,text)
    from public, anon, authenticated;
grant execute on function public.publish_educational_picture(uuid,text,text,text,text,text,smallint[],text,text)
    to authenticated;

create function public.read_educational_picture(p_id uuid, p_thumbnail boolean)
returns text
language sql stable security invoker set search_path = ''
as $$
    select encode(case when p_thumbnail then thumbnail else photo end,'base64')
    from public.educational_shared_pictures where id = p_id;
$$;
revoke all on function public.read_educational_picture(uuid,boolean) from public, anon, authenticated;
grant execute on function public.read_educational_picture(uuid,boolean) to authenticated;
