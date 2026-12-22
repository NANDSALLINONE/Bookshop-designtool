-- Active admins can change shared-picture titles and remove shared rows.
-- Column grants preserve the original picture, metadata and ownership.
grant update (title_si, title_en, title_ta), delete
    on public.educational_shared_pictures to authenticated;

create policy educational_shared_pictures_edit_titles on public.educational_shared_pictures
    for update to authenticated
    using (exists (
        select 1 from public.profiles
        where id = (select auth.uid()) and active is true and role = 'admin'
    ))
    with check (exists (
        select 1 from public.profiles
        where id = (select auth.uid()) and active is true and role = 'admin'
    ));

create policy educational_shared_pictures_remove on public.educational_shared_pictures
    for delete to authenticated
    using (exists (
        select 1 from public.profiles
        where id = (select auth.uid()) and active is true and role = 'admin'
    ));
