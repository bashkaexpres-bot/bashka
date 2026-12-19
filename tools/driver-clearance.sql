-- Hiring sign-off: who approved a driver for hire, and when. Additive and safe to run more than once.
alter table public.driver_dqf add column if not exists cleared_on date;
alter table public.driver_dqf add column if not exists cleared_by text;
notify pgrst, 'reload schema';
