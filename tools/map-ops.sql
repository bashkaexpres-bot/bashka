-- Truck destinations (for ETA) and breakdown alerts (from the Driver Portal).
-- Safe to run more than once.

create table if not exists public.truck_destinations (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null,
  address text not null,
  lat double precision not null,
  lng double precision not null,
  arrive_by timestamptz,
  active boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index if not exists truck_destinations_one_active
  on public.truck_destinations (vehicle_id) where active;

create table if not exists public.breakdown_alerts (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid,
  driver_name text,
  truck_code text,
  lat double precision,
  lng double precision,
  note text,
  status text not null default 'open' check (status in ('open','resolved')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists breakdown_alerts_open on public.breakdown_alerts (status, created_at desc);

alter table public.truck_destinations enable row level security;
alter table public.breakdown_alerts enable row level security;

drop policy if exists truck_destinations_staff on public.truck_destinations;
create policy truck_destinations_staff on public.truck_destinations
  for all to authenticated
  using (public.get_my_role() = any (array['admin','dispatcher']))
  with check (public.get_my_role() = any (array['admin','dispatcher']));

drop policy if exists breakdown_alerts_staff on public.breakdown_alerts;
create policy breakdown_alerts_staff on public.breakdown_alerts
  for all to authenticated
  using (public.get_my_role() = any (array['admin','dispatcher']))
  with check (public.get_my_role() = any (array['admin','dispatcher']));

-- A driver may report a breakdown for themselves, and see their own reports.
drop policy if exists breakdown_alerts_driver_insert on public.breakdown_alerts;
create policy breakdown_alerts_driver_insert on public.breakdown_alerts
  for insert to authenticated
  with check (driver_id in (select d.id from public.drivers d where d.profile_id = auth.uid()));

drop policy if exists breakdown_alerts_driver_select on public.breakdown_alerts;
create policy breakdown_alerts_driver_select on public.breakdown_alerts
  for select to authenticated
  using (driver_id in (select d.id from public.drivers d where d.profile_id = auth.uid()));

revoke all on public.truck_destinations, public.breakdown_alerts from anon;
grant select, insert, update, delete on public.truck_destinations, public.breakdown_alerts to authenticated;
