-- Test results that arrive by email (MRO reports as PDF). Additive and safe to run more than once.
-- The Google script sends each report to the portal; it lands here for you to confirm.
create table if not exists public.da_inbox (
  id           uuid primary key default gen_random_uuid(),
  source_key   text unique not null,
  received_at  timestamptz,
  from_addr    text,
  subject      text,
  file_name    text,
  file_path    text,
  parsed       jsonb not null default '{}'::jsonb,
  driver_id    uuid references public.drivers(id) on delete set null,
  status       text not null default 'new' check (status in ('new','needs_look','confirmed','dismissed')),
  urgent       boolean not null default false,
  note         text,
  handled_by   text,
  handled_at   timestamptz,
  created_at   timestamptz not null default now()
);
alter table public.da_inbox enable row level security;
revoke all on public.da_inbox from anon;
drop policy if exists da_inbox_admin_select on public.da_inbox;
drop policy if exists da_inbox_admin_update on public.da_inbox;
create policy da_inbox_admin_select on public.da_inbox for select to authenticated using (public.get_my_role() = 'admin');
create policy da_inbox_admin_update on public.da_inbox for update to authenticated using (public.get_my_role() = 'admin') with check (public.get_my_role() = 'admin');
grant select on public.da_inbox to authenticated;
grant update (driver_id, status, note, handled_by, handled_at) on public.da_inbox to authenticated;

-- admins can open the saved report PDFs
drop policy if exists da_inbox_obj_select on storage.objects;
create policy da_inbox_obj_select on storage.objects for select to authenticated
  using (bucket_id = 'driver-documents' and name like 'da-inbox/%' and public.get_my_role() = 'admin');
notify pgrst, 'reload schema';
