-- Driver documents: private files (license, medical card, MVR, drug test...) attached to a driver.
-- Files live in the existing PRIVATE bucket "driver-documents" under driver-files/<driver id>/...
-- Only admins can list, upload, open or delete them. Safe to run more than once.

create table if not exists public.driver_files (
  id          uuid primary key default gen_random_uuid(),
  driver_id   uuid not null references public.drivers(id) on delete cascade,
  doc_type    text not null check (doc_type in ('medical_card','license','mvr','drug_test','training','other')),
  file_path   text not null,
  file_name   text,
  expires_at  date,
  uploaded_by uuid,
  created_at  timestamptz not null default now()
);
create index if not exists driver_files_driver_idx on public.driver_files (driver_id, created_at desc);

alter table public.driver_files enable row level security;
revoke all on public.driver_files from anon;
grant select, insert, delete on public.driver_files to authenticated;

drop policy if exists driver_files_admin_select on public.driver_files;
drop policy if exists driver_files_admin_insert on public.driver_files;
drop policy if exists driver_files_admin_delete on public.driver_files;
create policy driver_files_admin_select on public.driver_files for select to authenticated using (public.get_my_role() = 'admin');
create policy driver_files_admin_insert on public.driver_files for insert to authenticated with check (public.get_my_role() = 'admin');
create policy driver_files_admin_delete on public.driver_files for delete to authenticated using (public.get_my_role() = 'admin');

-- Storage rules for the files themselves (private bucket, admins only, only inside driver-files/)
drop policy if exists driver_files_obj_select on storage.objects;
drop policy if exists driver_files_obj_insert on storage.objects;
drop policy if exists driver_files_obj_delete on storage.objects;
create policy driver_files_obj_select on storage.objects for select to authenticated
  using (bucket_id = 'driver-documents' and name like 'driver-files/%' and public.get_my_role() = 'admin');
create policy driver_files_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'driver-documents' and name like 'driver-files/%' and public.get_my_role() = 'admin');
create policy driver_files_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'driver-documents' and name like 'driver-files/%' and public.get_my_role() = 'admin');
