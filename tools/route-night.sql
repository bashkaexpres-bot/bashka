-- Midnight route email: who has which route tonight, and which routes have nobody.
-- Read-only. Only the server (service role) can call it; no browser, no driver.
create or replace function public.report_route_assignments(p_date date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a jsonb; idle jsonb; un jsonb; w int;
begin
  select coalesce(jsonb_agg(jsonb_build_object('driver', x.driver_name, 'route', x.route_name, 'edited', coalesce(x.is_override, false))
           order by x.driver_name, x.route_name), '[]'::jsonb)
    into a
    from public.admin_get_week_route_assignments(p_date) x
   where x.assignment_date = p_date and x.route_id is not null;

  select coalesce(jsonb_agg(distinct x.driver_name), '[]'::jsonb)
    into idle
    from public.admin_get_week_route_assignments(p_date) x
   where x.assignment_date = p_date and x.route_id is null
     and not exists (select 1 from public.admin_get_week_route_assignments(p_date) y
                      where y.driver_id = x.driver_id and y.assignment_date = p_date and y.route_id is not null);

  select coalesce(jsonb_agg(jsonb_build_object('route', r.name, 'customer', r.customer_name,
           'pickup', to_char(r.pickup_time, 'HH12:MI AM')) order by r.pickup_time nulls last, r.name), '[]'::jsonb)
    into un
    from public.payroll_routes r
   where r.active
     and r.id not in (select x.route_id from public.admin_get_week_route_assignments(p_date) x
                       where x.assignment_date = p_date and x.route_id is not null);

  select count(*) into w
    from public.jobs j
   where j.status = 'pending' and j.assigned_driver is null and j.route_id is not null
     and coalesce((j.scheduled_time at time zone 'America/Chicago')::date,
                  (j.created_at at time zone 'America/Chicago')::date) = p_date;

  return jsonb_build_object('assigned', a, 'idle_drivers', idle, 'unassigned_routes', un, 'waiting_shipments', w);
end $$;

revoke all on function public.report_route_assignments(date) from public, anon, authenticated;
grant execute on function public.report_route_assignments(date) to service_role;
