-- 0020: keep Paystack TEST and LIVE plans separate. Safe to run more than once. Nothing is deleted.
-- Paystack test and live are two different worlds: a plan code made in test mode does not exist in live mode.
-- Existing rows were all made in test mode, so they are labelled 'test' and stay working for test mode.
alter table public.sv_plans add column if not exists mode text not null default 'test';
alter table public.sv_plans drop constraint if exists sv_plans_mode_check;
alter table public.sv_plans add constraint sv_plans_mode_check check (mode in ('test','live'));
alter table public.sv_plans drop constraint if exists sv_plans_pkey;
alter table public.sv_plans add primary key (mode, key);
alter table public.sv_payments add column if not exists mode text not null default 'test';
select mode, count(*) as plans from public.sv_plans group by mode;
