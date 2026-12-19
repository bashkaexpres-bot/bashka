-- Customer invoices (Best Link weekly settlement). Admin-only. Safe to run more than once.
-- Run the whole file in Supabase > SQL Editor.
create table if not exists public.invoice_rates (
  id          bigint generated always as identity primary key,
  sort        int not null default 0,
  route_name  text not null,
  code        text,
  acct_code   text,
  hub_alloc   text,
  daily       jsonb not null default '[0,0,0,0,0,0,0]'::jsonb,  -- Sun..Sat
  fsc_pct     numeric not null default 0,                         -- 0.3 = 30%
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create table if not exists public.customer_invoices (
  id            uuid primary key default gen_random_uuid(),
  customer      text not null default 'Best Link',
  period_start  date not null,
  period_end    date not null,
  status        text not null default 'draft',   -- draft | sent | paid
  lines         jsonb not null default '[]'::jsonb,
  base          numeric not null default 0,
  fsc           numeric not null default 0,
  total         numeric not null default 0,
  sent_on       date,
  expected_pay  date,
  paid_on       date,
  paid_amount   numeric,
  statement     jsonb,                            -- what Best Link sent (parsed) + our review
  note          text,
  created_by    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (customer, period_start)
);
alter table public.invoice_rates enable row level security;
alter table public.customer_invoices enable row level security;
revoke all on public.invoice_rates from anon;
revoke all on public.customer_invoices from anon;
do $$ declare t text; begin
  foreach t in array array['invoice_rates','customer_invoices'] loop
    execute format('drop policy if exists %I on public.%I', t||'_admin_all', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.get_my_role() = ''admin'') with check (public.get_my_role() = ''admin'')', t||'_admin_all', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
-- starting rate card (the 53 recurring runs from the 11/08-11/14/26 settlement), only if empty
insert into public.invoice_rates (sort, route_name, code, acct_code, hub_alloc, daily, fsc_pct)
select * from (values
  (1, 'Cardinal Linehaul Greenville, WI', '619', '53040', 'Greenville LH', '[0.0, 918.0, 918.0, 918.0, 918.0, 918.0, 0.0]'::jsonb, 0.3),
  (2, 'Cardinal Linehaul Crystal Falls, MI', '682', '53040', 'Crystal Falls LH', '[0.0, 1071.0, 1071.0, 1071.0, 1071.0, 1071.0, 0.0]'::jsonb, 0.3),
  (3, 'Cardinal Linehaul Wausau, WI', '618', '53040', 'Wausau LH', '[0.0, 714.0, 714.0, 714.0, 714.0, 714.0, 0.0]'::jsonb, 0.3),
  (4, 'Courier Express, Wausau, WI', '618.1', '53040', 'Wausau LH', '[0.0, 75.0, 75.0, 75.0, 75.0, 75.0, 0.0]'::jsonb, 0.3),
  (5, 'ABC Linehaul Wausau, WI', '684', '53040', 'Wausau LH', '[0.0, 867.0, 867.0, 867.0, 867.0, 867.0, 0.0]'::jsonb, 0.3),
  (6, 'Cardinal Linehaul Duluth, MN', '630', '53040', 'Duluth LH', '[0.0, 708.9, 708.9, 708.9, 708.9, 708.9, 0.0]'::jsonb, 0.3),
  (7, 'ABC Linehaul Duluth, MN', '620', '53040', 'Duluth LH', '[0.0, 867.0, 867.0, 867.0, 867.0, 867.0, 0.0]'::jsonb, 0.3),
  (8, 'ABC/Cardinal Linehaul Eau Claire, WI', '621.1/621.2/621.3', '53040', 'Eau Claire LH', '[0.0, 525.0, 525.0, 525.0, 525.0, 525.0, 0.0]'::jsonb, 0.3),
  (9, 'Cardinal Linehaul Mankato, MN', '647', '53040', 'Mankato LH', '[0.0, 420.24, 420.24, 420.24, 420.24, 420.24, 0.0]'::jsonb, 0.3),
  (10, 'ABC Linehaul Mankato, MN', '623', '53040', 'Mankato LH', '[0.0, 420.24, 420.24, 420.24, 420.24, 420.24, 0.0]'::jsonb, 0.3),
  (11, 'ABC/Cardinal Linehaul Fargo, ND', '617.2/617.3', '53040', 'Fargo LH', '[0.0, 1339.52, 1339.52, 1339.52, 1339.52, 1339.52, 0.0]'::jsonb, 0.3),
  (12, 'ABC Linehaul La Crosse, WI', '622', '53040', 'La Crosse LH', '[0.0, 577.83, 577.83, 577.83, 577.83, 577.83, 0.0]'::jsonb, 0.3),
  (13, 'ABC Linehaul Mason City, IA', '646', '53040', 'Mason City LH', '[0.0, 446.51, 446.51, 446.51, 446.51, 446.51, 0.0]'::jsonb, 0.3),
  (14, 'Cardinal Linehaul - Hudson to Minneapolis (picking up Clearwater freight)', '624.2', '53040', 'Clearwater LH', '[0.0, 178.5, 178.5, 178.5, 178.5, 178.5, 0.0]'::jsonb, 0.3),
  (15, 'ABC - CAC/CAH Linehaul to Minneapolis, Clearwater, MN (ABC, CAH to CLW)', '624.1', '53040', 'Clearwater LH', '[0.0, 541.06, 541.06, 541.06, 541.06, 541.06, 0.0]'::jsonb, 0.3),
  (16, 'ABC - CBE Linehaul to Minneapolis, MN  53''', '625', '53040', 'Minneapolis LH', '[0.0, 288.92, 288.92, 288.92, 288.92, 288.92, 0.0]'::jsonb, 0.3),
  (17, 'ABC - CB2 Linehaul to Minneapolis, MN  26''', '626', '53040', 'Minneapolis LH', '[0.0, 210.12, 210.12, 210.12, 210.12, 210.12, 0.0]'::jsonb, 0.3),
  (18, 'Cardinal Linehaul La Crosse, WI', '632', '53040', 'La Crosse LH', '[0.0, 500.0, 500.0, 500.0, 500.0, 500.0, 0.0]'::jsonb, 0.3),
  (19, 'Cardinal Linehaul #1 to Minneapolis 26''', '691', '53040', 'Minneapolis LH', '[0.0, 200.0, 200.0, 200.0, 200.0, 200.0, 0.0]'::jsonb, 0.3),
  (20, 'ABC & Cardinal Outstate Friday PM Linehaul to Minneapolis (Fri Only)', '663.1/663.2', '53040', 'Minneapolis LH', '[0.0, 0.0, 0.0, 0.0, 0.0, 229.5, 0.0]'::jsonb, 0.3),
  (21, 'Cardinal Local Friday PM Linehaul to Minneapolis (Fri Only)', '693', '53040', 'Minneapolis LH', '[0.0, 0.0, 0.0, 0.0, 0.0, 127.5, 0.0]'::jsonb, 0.3),
  (22, 'ABC - Dock Truck Delivery to MWI Animal Health Shakopee  (Wednesday Only)', 'ANIMAL HLTH', '53030', 'Minneapolis LH', '[0.0, 0.0, 0.0, 51.0, 0.0, 0.0, 0.0]'::jsonb, 0.3),
  (23, 'Cencora - MWI Animal Health Shakopee (M,W,TH)', '780 LH', '53040', 'Minneapolis LH', '[0.0, 125.0, 125.0, 125.0, 125.0, 0.0, 0.0]'::jsonb, 0.3),
  (24, 'ABC Shakopee Walgreens MFC', '790 LH', '53030', 'Minneapolis LH', '[0.0, 300.0, 300.0, 300.0, 300.0, 300.0, 0.0]'::jsonb, 0.3),
  (25, 'ABC Shakopee Walgreens MFC', '794 LH', '53030', 'Minneapolis LH', '[0.0, 300.0, 300.0, 300.0, 300.0, 300.0, 0.0]'::jsonb, 0.3),
  (26, 'Payment for Bashka providing storage trailers to ABC  (2 @ $153/wk each, paid on Fridays)', 'STORAGE PAL STORAGE TOT', '53040', 'Minneapolis LH', '[0.0, 0.0, 0.0, 0.0, 0.0, 306.0, 0.0]'::jsonb, 0),
  (27, 'McKesson Linehaul from Capital Minneapolis to Capital Duluth', '606', '53040', 'Duluth LH', '[0.0, 924.46, 924.46, 924.46, 924.46, 924.46, 0.0]'::jsonb, 0.3),
  (28, 'McKesson Clear Lake to Minneapolis - Afternoon #1 Linehaul', '670', '53040', 'Minneapolis LH', '[0.0, 446.51, 446.51, 446.51, 446.51, 446.51, 0.0]'::jsonb, 0.3),
  (29, 'McKesson Clear Lake to Minneapolis - Afternoon #2 Linehaul', '671', '53040', 'Minneapolis LH', '[0.0, 446.51, 446.51, 446.51, 446.51, 446.51, 0.0]'::jsonb, 0.3),
  (30, 'Dealer Tire Linehaul Arden Hills MN to Minneapolis', '723', '53040', 'Minneapolis', '[0.0, 229.5, 229.5, 229.5, 229.5, 229.5, 0.0]'::jsonb, 0.3),
  (31, 'Wal-Mart  Madison to Minneapolis', '782', '53030', 'Minneapolis', '[950.0, 1300.0, 1300.0, 1300.0, 1300.0, 1300.0, 0.0]'::jsonb, 0.3),
  (32, 'MSP AM Delivery Route 329', '329', '53030', 'Minneapolis', '[0.0, 205.0, 205.0, 205.0, 205.0, 205.0, 0.0]'::jsonb, 0.1),
  (33, 'MSP AM Delivery Route 330', '330', '53030', 'Minneapolis', '[0.0, 210.0, 210.0, 210.0, 210.0, 210.0, 0.0]'::jsonb, 0.1),
  (34, 'MSP AM Delivery Route 331', '331/M31', '53030', 'Minneapolis', '[0.0, 209.5, 209.5, 209.5, 209.5, 209.5, 0.0]'::jsonb, 0.1),
  (35, 'MSP AM Delivery Route 332', '332', '53030', 'Minneapolis', '[0.0, 168.0, 168.0, 168.0, 168.0, 168.0, 0.0]'::jsonb, 0.1),
  (36, 'MSP AM Delivery Route 333', '333/M33', '53030', 'Minneapolis', '[0.0, 236.25, 236.25, 236.25, 236.25, 236.25, 0.0]'::jsonb, 0.1),
  (37, 'MSP AM Delivery Route 334', '334/M34', '53030', 'Minneapolis', '[0.0, 162.75, 162.75, 162.75, 162.75, 162.75, 0.0]'::jsonb, 0.1),
  (38, 'MSP AM Delivery Route 335', '335', '53030', 'Minneapolis', '[0.0, 167.5, 167.5, 167.5, 167.5, 167.5, 0.0]'::jsonb, 0.1),
  (39, 'MSP AM Delivery Route 347', '347', '53030', 'Minneapolis', '[0.0, 102.0, 102.0, 102.0, 102.0, 102.0, 0.0]'::jsonb, 0.1),
  (40, 'MSP AM Delivery Route 348', '348', '53030', 'Minneapolis', '[0.0, 153.0, 153.0, 153.0, 153.0, 153.0, 0.0]'::jsonb, 0.1),
  (41, 'MSP AM Delivery Route 350', '350', '53030', 'Minneapolis', '[0.0, 193.0, 193.0, 193.0, 193.0, 193.0, 0.0]'::jsonb, 0.1),
  (42, 'MSP PM Delivery Route 337', '337', '53030', 'Minneapolis', '[0.0, 121.0, 121.0, 121.0, 121.0, 121.0, 0.0]'::jsonb, 0.1),
  (43, 'MSP PM Delivery Route 338', '338', '53030', 'Minneapolis', '[0.0, 81.6, 81.6, 81.6, 81.6, 81.6, 0.0]'::jsonb, 0.1),
  (44, 'MSP PM Delivery Route 339', 'M39', '53030', 'Minneapolis', '[0.0, 163.2, 163.2, 163.2, 163.2, 163.2, 0.0]'::jsonb, 0.1),
  (45, 'MSP PM Delivery Route 340', '340', '53030', 'Minneapolis', '[0.0, 96.9, 96.9, 96.9, 96.9, 96.9, 0.0]'::jsonb, 0.1),
  (46, 'MSP PM Delivery Route 341', '341', '53030', 'Minneapolis', '[0.0, 132.6, 132.6, 132.6, 132.6, 132.6, 0.0]'::jsonb, 0.1),
  (47, 'MSP PM Delivery Route 342', '342', '53030', 'Minneapolis', '[0.0, 81.6, 81.6, 81.6, 81.6, 81.6, 0.0]'::jsonb, 0.1),
  (48, 'MSP PM Delivery Route 345', '345', '53030', 'Minneapolis', '[0.0, 76.5, 76.5, 76.5, 76.5, 76.5, 0.0]'::jsonb, 0.1),
  (49, 'MSP AM Cardinal Delivery Route-HyVee Fufilment Ctr, Consonus, Axixa - Cardinal Route 180', '280', '53030', 'Minneapolis', '[0.0, 255.0, 255.0, 255.0, 255.0, 255.0, 0.0]'::jsonb, 0),
  (50, 'MSP Friday Cardinal Route 188 Delivery-Alixa  (Fri PM Only)', '288', '53030', 'Minneapolis', '[0.0, 0.0, 0.0, 0.0, 0.0, 102.0, 0.0]'::jsonb, 0),
  (51, 'AM Pharma Sort (8 sorters @ $50 each)', 'Sort MSP2', '53030', 'Minneapolis', '[0.0, 400.0, 400.0, 400.0, 400.0, 400.0, 0.0]'::jsonb, 0),
  (52, 'Bashka Backup Driver Pay', 'Backup Driver', '53040', 'Minneapolis', '[0.0, 100.0, 100.0, 100.0, 100.0, 100.0, 0.0]'::jsonb, 0),
  (53, 'Bashka-Minneapolis Dock Person Load/Unload/Move LH Trucks', 'Dock Person', '53040', 'Minneapolis', '[0.0, 125.0, 125.0, 125.0, 125.0, 125.0, 0.0]'::jsonb, 0)
) as v(sort, route_name, code, acct_code, hub_alloc, daily, fsc_pct)
where not exists (select 1 from public.invoice_rates);
