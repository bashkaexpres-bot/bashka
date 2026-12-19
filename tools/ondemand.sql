-- On-demand runs (billed separately from the weekly Best Link invoice). Admin-only. Safe to run more than once.
create table if not exists public.ondemand_runs (
  id          uuid primary key default gen_random_uuid(),
  run_date    date not null,
  week_start  date not null,
  name        text not null,
  amount      numeric not null default 0,
  fsc_pct     numeric not null default 0,
  status      text not null default 'unbilled',   -- unbilled | billed | paid
  billed_on   date,
  paid_on     date,
  note        text,
  created_by  text,
  created_at  timestamptz not null default now()
);
create index if not exists ondemand_runs_week_idx on public.ondemand_runs (week_start desc);
alter table public.ondemand_runs enable row level security;
revoke all on public.ondemand_runs from anon;
drop policy if exists ondemand_runs_admin_all on public.ondemand_runs;
create policy ondemand_runs_admin_all on public.ondemand_runs for all to authenticated using (public.get_my_role() = 'admin') with check (public.get_my_role() = 'admin');
grant select, insert, update, delete on public.ondemand_runs to authenticated;
-- the runs Ali listed (suggested market prices; edit in the portal), only if the table is empty
insert into public.ondemand_runs (run_date, week_start, name, amount, fsc_pct, note)
select * from (values
  ('2026-11-13'::date, '2026-11-08'::date, 'Minneapolis to Sioux Falls - 53'' semi', 925::numeric, 0.3::numeric, 'Not on the 11/08 statement - check if it was paid'),
  ('2026-12-08'::date, '2026-12-06'::date, 'AM Clear Lake, IA to MSP - 26'' box (McKesson, O50 route)', 446.51, 0.3, 'Same price as the regular McKesson Clear Lake lane'),
  ('2026-12-08'::date, '2026-12-06'::date, 'PM MSP to Eden Prairie / HealthPartners - 26'' box (McKesson)', 235, 0.1, null),
  ('2026-12-10'::date, '2026-12-06'::date, 'AM Minneapolis - McKesson empties (Allina warehouse) - 26'' box', 215, 0.1, null),
  ('2026-12-13'::date, '2026-12-13'::date, 'Minneapolis to Sioux Falls - 53'' semi', 925, 0.3, null),
  ('2026-12-17'::date, '2026-12-13'::date, 'AM Rogers to Medline - 26'' box (Cardinal)', 265, 0.1, 'Confirm miles'),
  ('2026-12-18'::date, '2026-12-13'::date, 'AM Clearwater to Brainerd - 53'' semi (McKesson)', 475, 0.3, null),
  ('2026-12-18'::date, '2026-12-13'::date, 'AM Minneapolis - McKesson empties (Allina warehouse) - 26'' box', 215, 0.1, null)
) as v(run_date, week_start, name, amount, fsc_pct, note)
where not exists (select 1 from public.ondemand_runs);
