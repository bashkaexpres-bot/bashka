-- Breakdown alert to Ali's phone (by email). Run once; safe to run again.
-- Adds a "mailed" mark so each breakdown is emailed only once. Only the server (service role) can call the function.
alter table public.breakdown_alerts add column if not exists emailed_at timestamptz;

create or replace function public.take_new_breakdowns()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare r jsonb;
begin
  with t as (
    update public.breakdown_alerts b set emailed_at = now()
    where b.status = 'open' and b.emailed_at is null and b.created_at > now() - interval '12 hours'
    returning b.id, b.driver_id, b.driver_name, b.truck_code, b.lat, b.lng, b.note, b.created_at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'driver', coalesce(t.driver_name, d.full_name), 'phone', d.phone, 'truck', t.truck_code,
    'lat', t.lat, 'lng', t.lng, 'note', t.note, 'at', t.created_at) order by t.created_at), '[]'::jsonb)
  into r from t left join public.drivers d on d.id = t.driver_id;
  return r;
end $$;

revoke all on function public.take_new_breakdowns() from public, anon, authenticated;
grant execute on function public.take_new_breakdowns() to service_role;
