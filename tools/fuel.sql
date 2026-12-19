-- Fuel Checker (Mudflap transactions). Admin-only. Additive and safe to run more than once.
-- Run the whole file in Supabase > SQL Editor.
create table if not exists public.fuel_tx (
  tx_id        text primary key,
  visit_at     text,
  day          date,
  posted_on    text,
  status       text,
  last4        text,
  card_name    text,
  vehicle      text,
  stop         text,
  city         text,
  state        text,
  product      text,
  gallons      numeric,
  price        numeric,
  retail       numeric,
  fuel_amount  numeric,
  non_fuel     numeric,
  paid         numeric,
  savings      numeric,
  network      text,
  checked_by   text,
  checked_at   timestamptz,
  note         text,
  created_at   timestamptz not null default now()
);
create index if not exists fuel_tx_day_idx on public.fuel_tx (day desc);
alter table public.fuel_tx enable row level security;
revoke all on public.fuel_tx from anon;
drop policy if exists fuel_tx_admin_select on public.fuel_tx;
drop policy if exists fuel_tx_admin_insert on public.fuel_tx;
drop policy if exists fuel_tx_admin_update on public.fuel_tx;
create policy fuel_tx_admin_select on public.fuel_tx for select to authenticated using (public.get_my_role() = 'admin');
create policy fuel_tx_admin_insert on public.fuel_tx for insert to authenticated with check (public.get_my_role() = 'admin');
create policy fuel_tx_admin_update on public.fuel_tx for update to authenticated using (public.get_my_role() = 'admin') with check (public.get_my_role() = 'admin');
grant select, insert on public.fuel_tx to authenticated;
-- the upload may refresh a pending charge once it posts; the checked/note columns are only changed by "Mark checked"
grant update on public.fuel_tx to authenticated;
notify pgrst, 'reload schema';
