-- Driver Compliance (FMCSA 49 CFR parts 391, 382, 40, 380). Admin-only. Safe to run more than once.
-- Adds NEW tables and widens the existing driver_files table. Nothing is deleted or changed in existing rows.
-- Run the whole file in Supabase > SQL Editor.

-- ---------------------------------------------------------------------------
-- 1. Driver file profile (one row per driver): hire/termination dates, CDL or non-CDL, medical + road test details
-- ---------------------------------------------------------------------------
create table if not exists public.driver_dqf (
  driver_id                uuid primary key references public.drivers(id) on delete cascade,
  hire_date                date,
  terminated_on            date,
  cdl_holder               boolean not null default true,      -- false = non-CDL (box truck): no Part 382 testing / Clearinghouse
  endorsements             text,
  first_cdl_issued         date,                                -- ELDT (Part 380) applies if issued on/after 2022-02-07
  eldt_completed_on        date,
  med_cert_issued_on       date,
  med_examiner_name        text,
  med_examiner_registry_no text,
  med_registry_verified_on date,                                -- non-CDL: note that the examiner is on the National Registry (391.23(m))
  has_variance             boolean not null default false,      -- medical variance / Skill Performance Evaluation / exemption
  variance_kind            text,
  variance_expires         date,
  road_test_kind           text check (road_test_kind in ('road_test','cdl_in_lieu','not_required')),
  road_test_on             date,
  first_duty_on            date,                                -- first day driving a CMV (pre-employment test must be earlier)
  pool_from                date,                                -- random pool dates (default: hire date .. termination date)
  pool_to                  date,
  policy_receipt_on        date,                                -- signed receipt of the drug and alcohol policy (382.601)
  notes                    text,
  updated_at               timestamptz not null default now(),
  updated_by               uuid default auth.uid()
);

-- ---------------------------------------------------------------------------
-- 2. MVRs and the annual review (391.23, 391.25, 391.51(b)(6))
-- ---------------------------------------------------------------------------
create table if not exists public.driver_mvr_reviews (
  id          uuid primary key default gen_random_uuid(),
  driver_id   uuid not null references public.drivers(id) on delete cascade,
  kind        text not null check (kind in ('initial','annual','medical_status')),
  mvr_date    date not null,
  state       text,
  reviewed_on date,
  reviewed_by text,
  result      text check (result in ('qualified','disqualified','needs_followup')),
  violations  text,
  notes       text,
  voided_at   timestamptz,
  void_reason text,
  voided_by   uuid,
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid()
);
create index if not exists driver_mvr_driver_idx on public.driver_mvr_reviews (driver_id, mvr_date desc);

-- ---------------------------------------------------------------------------
-- 3. Drug and Alcohol Clearinghouse queries (382.701) - keep each query record 3 years
-- ---------------------------------------------------------------------------
create table if not exists public.driver_ch_queries (
  id           uuid primary key default gen_random_uuid(),
  driver_id    uuid not null references public.drivers(id) on delete cascade,
  query_type   text not null check (query_type in ('pre_employment_full','annual_limited','annual_full','follow_on_full')),
  queried_on   date not null,
  consent_on   date,
  result       text not null default 'no_record' check (result in ('no_record','record_found')),
  notes        text,
  voided_at    timestamptz,
  void_reason  text,
  voided_by    uuid,
  created_at   timestamptz not null default now(),
  created_by   uuid default auth.uid()
);
create index if not exists driver_ch_driver_idx on public.driver_ch_queries (driver_id, queried_on desc);

-- ---------------------------------------------------------------------------
-- 4. Drug and alcohol tests (382.301-.311)
-- ---------------------------------------------------------------------------
create table if not exists public.driver_dot_tests (
  id            uuid primary key default gen_random_uuid(),
  driver_id     uuid not null references public.drivers(id) on delete cascade,
  test_kind     text not null check (test_kind in ('pre_employment','random','post_accident','reasonable_suspicion','return_to_duty','follow_up')),
  substance     text not null check (substance in ('drug','alcohol')),
  test_date     date not null,
  selected_on   date,                                            -- random: date the driver was notified of the selection
  triggered_at  timestamptz,                                     -- post-accident / reasonable suspicion: when it happened
  tested_at     timestamptz,                                     -- when the sample / breath test was taken
  result        text not null default 'pending' check (result in ('pending','negative','negative_dilute','positive','refusal','cancelled')),
  alcohol_level numeric(4,3),
  mro_verified_on date,
  site          text,
  notes         text,
  voided_at     timestamptz,
  void_reason   text,
  voided_by     uuid,
  created_at    timestamptz not null default now(),
  created_by    uuid default auth.uid()
);
create index if not exists driver_tests_driver_idx on public.driver_dot_tests (driver_id, test_date desc);
create index if not exists driver_tests_date_idx on public.driver_dot_tests (test_date);

-- ---------------------------------------------------------------------------
-- 5. Violation / return-to-duty workflow (positive, refusal, alcohol 0.04 or more)
-- ---------------------------------------------------------------------------
create table if not exists public.driver_dot_violations (
  id                       uuid primary key default gen_random_uuid(),
  driver_id                uuid not null references public.drivers(id) on delete cascade,
  test_id                  uuid references public.driver_dot_tests(id) on delete set null,
  kind                     text not null default 'positive_drug' check (kind in ('positive_drug','alcohol_04','refusal','actual_knowledge','other')),
  occurred_on              date not null,
  removed_from_duty_on     date,
  reported_to_clearinghouse_on date,
  sap_referral_on          date,
  sap_name                 text,
  rtd_test_on              date,
  rtd_result               text check (rtd_result in ('negative','positive','refusal')),
  followup_tests_required  int,
  followup_period_months   int,
  followup_plan_on         date,
  followup_completed_on    date,
  closed_on                date,
  notes                    text,
  voided_at                timestamptz,
  void_reason              text,
  voided_by                uuid,
  created_at               timestamptz not null default now(),
  created_by               uuid default auth.uid()
);
create index if not exists driver_viol_driver_idx on public.driver_dot_violations (driver_id);

-- ---------------------------------------------------------------------------
-- 6. Company-level drug and alcohol program records (policy, supervisor training, consortium, MRO, SAP, Clearinghouse registration...)
-- ---------------------------------------------------------------------------
create table if not exists public.da_program_items (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('policy','educational_materials','supervisor_training','consortium','mro','sap','clearinghouse_registration','query_plan','mis_report','other')),
  title       text,
  person_name text,
  item_date   date,
  review_due  date,
  details     text,
  voided_at   timestamptz,
  void_reason text,
  voided_by   uuid,
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid()
);

-- ---------------------------------------------------------------------------
-- 7. Widen the existing driver_files table (more document types, dates, links to records, company documents)
-- ---------------------------------------------------------------------------
alter table public.driver_files alter column driver_id drop not null;
alter table public.driver_files add column if not exists doc_date     date;
alter table public.driver_files add column if not exists retain_years int;
alter table public.driver_files add column if not exists record_kind  text;
alter table public.driver_files add column if not exists record_id    uuid;
alter table public.driver_files add column if not exists notes        text;

do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.driver_files'::regclass and contype = 'c'
             and (pg_get_constraintdef(oid) ilike '%doc_type%' or conname = 'driver_files_owner_check')
  loop
    execute format('alter table public.driver_files drop constraint %I', c);
  end loop;
  alter table public.driver_files add constraint driver_files_doc_type_check check (doc_type in (
    'medical_card','license','mvr','drug_test','training','other',
    'application','road_test','prev_employer','psp','medical_variance','registry_note','eldt',
    'clearinghouse_consent','clearinghouse_result','policy_receipt',
    'da_result','da_collection','sap_report','followup_plan','refusal_doc','observation_record',
    'program_policy','program_training','program_other'));
  alter table public.driver_files add constraint driver_files_owner_check
    check (driver_id is not null or left(doc_type, 8) = 'program_');
end $$;

-- ---------------------------------------------------------------------------
-- 8. Record-keeping guard: a file cannot be deleted before FMCSA's retention period is over.
--    DQF items: employment + 3 years (annual MVR, review note, medical certificate, variance and registry note: 3 years from the document date).
--    Drug and alcohol: 5 years (positive, refusal, alcohol 0.02+, SAP), 2 years (collection records), 1 year (negatives), set when the file is added.
-- ---------------------------------------------------------------------------
create or replace function public.driver_file_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare base date; keep date; term date;
begin
  base := coalesce(old.doc_date, old.created_at::date);
  if old.doc_type in ('other','program_other') then
    return old;
  elsif old.retain_years is not null then
    keep := (base + make_interval(years => old.retain_years))::date;
  elsif old.doc_type in ('mvr','medical_card','medical_variance','registry_note') then
    keep := (base + interval '3 years')::date;
  elsif old.doc_type in ('da_result','da_collection','sap_report','followup_plan','refusal_doc','observation_record','program_training','program_policy') then
    keep := (base + interval '5 years')::date;
  elsif old.doc_type = 'drug_test' then
    keep := (base + interval '1 year')::date;
  else
    select terminated_on into term from public.driver_dqf where driver_id = old.driver_id;
    keep := case when term is null then null else (term + interval '3 years')::date end;
  end if;
  if keep is null then
    raise exception 'FMCSA record-keeping: this document must be kept while the driver is employed and for 3 years after. Set a termination date first.' using errcode = 'P0001';
  elsif keep > (now() at time zone 'America/Chicago')::date then
    raise exception 'FMCSA record-keeping: this document must be kept until %.', to_char(keep, 'MM/DD/YYYY') using errcode = 'P0001';
  end if;
  return old;
end $$;

drop trigger if exists driver_files_guard on public.driver_files;
create trigger driver_files_guard before delete on public.driver_files
  for each row execute function public.driver_file_guard();

-- A stored file can only be removed from storage after its record is gone (the record delete above is what enforces retention).
drop policy if exists driver_files_obj_delete on storage.objects;
create policy driver_files_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'driver-documents' and name like 'driver-files/%' and public.get_my_role() = 'admin'
         and not exists (select 1 from public.driver_files f where f.file_path = storage.objects.name));

-- ---------------------------------------------------------------------------
-- 9. Who can see and change these records: admins only. Records are never deleted from the portal, only voided with a reason.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['driver_dqf','driver_mvr_reviews','driver_ch_queries','driver_dot_tests','driver_dot_violations','da_program_items']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin_update', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.get_my_role() = ''admin'')', t || '_admin_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.get_my_role() = ''admin'')', t || '_admin_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.get_my_role() = ''admin'') with check (public.get_my_role() = ''admin'')', t || '_admin_update', t);
    execute format('grant select, insert on public.%I to authenticated', t);
  end loop;
end $$;

-- driver_dqf is edited as a whole; every other table can only be voided (never edited, never deleted)
grant update on public.driver_dqf to authenticated;
grant update (voided_at, void_reason, voided_by) on public.driver_mvr_reviews to authenticated;
grant update (voided_at, void_reason, voided_by) on public.driver_ch_queries to authenticated;
grant update (voided_at, void_reason, voided_by) on public.driver_dot_tests to authenticated;
grant update (voided_at, void_reason, voided_by) on public.da_program_items to authenticated;
-- the violation workflow is filled in step by step, so its steps can be updated
grant update (removed_from_duty_on, reported_to_clearinghouse_on, sap_referral_on, sap_name, rtd_test_on, rtd_result,
              followup_tests_required, followup_period_months, followup_plan_on, followup_completed_on, closed_on, notes,
              voided_at, void_reason, voided_by) on public.driver_dot_violations to authenticated;
-- documents can be added and described (and deleted only after the retention period, by the guard above)
grant insert, update (notes, expires_at) on public.driver_files to authenticated;
drop policy if exists driver_files_admin_update on public.driver_files;
create policy driver_files_admin_update on public.driver_files for update to authenticated
  using (public.get_my_role() = 'admin') with check (public.get_my_role() = 'admin');

notify pgrst, 'reload schema';
