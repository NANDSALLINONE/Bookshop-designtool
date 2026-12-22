-- Published Wikimedia Commons pictures use the existing private shared library.
alter table public.educational_shared_pictures
    add column commons_page_id bigint check (commons_page_id > 0),
    add column source_author text check (char_length(source_author) between 1 and 500),
    add column source_license text check (char_length(source_license) between 1 and 40),
    add column source_title text check (char_length(source_title) between 1 and 500),
    add constraint educational_commons_credit_complete check (
        (commons_page_id is null and source_author is null and source_license is null and source_title is null)
        or (commons_page_id is not null and source_author is not null and source_license is not null and source_title is not null)
    );

create unique index educational_shared_commons_page_idx
    on public.educational_shared_pictures (commons_page_id)
    where commons_page_id is not null;

grant select (commons_page_id, source_author, source_license, source_title)
    on public.educational_shared_pictures to authenticated;
grant select (id, commons_page_id),
    insert (id, created_by, title_si, title_en, title_ta, category, subject, grades, photo, thumbnail,
            commons_page_id, source_author, source_license, source_title)
    on public.educational_shared_pictures to service_role;
