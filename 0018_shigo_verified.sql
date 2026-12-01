-- 0018: Shigo Verified subscriptions (Paystack). Additive, safe to re-run. Needs 0009 (founder) and 0012 first.
-- The subscriber badge is stored separately from the official badges the founder awards (profiles.badge).
alter table public.profiles add column if not exists verified_until timestamptz;
grant select (verified_until) on public.profiles to authenticated;

create table if not exists public.sv_plans (
  key text primary key check (key in ('monthly','quarterly','yearly')),
  code text not null,
  created_at timestamptz not null default now());
create table if not exists public.sv_subscriptions (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  plan text,
  status text not null default 'inactive' check (status in ('inactive','active','non_renewing','past_due','expired','cancelled')),
  started_at timestamptz,
  verified_until timestamptz,
  next_billing timestamptz,
  auto_renew boolean not null default false,
  customer_code text,
  subscription_code text,
  last_reference text,
  updated_at timestamptz not null default now());
create table if not exists public.sv_payments (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  user_id uuid references public.profiles(id) on delete set null,
  plan text,
  amount_kobo int,
  currency text not null default 'NGN',
  paystack_id bigint,
  status text not null default 'pending' check (status in ('pending','success','failed','abandoned','rejected')),
  kind text not null default 'initial' check (kind in ('initial','renewal')),
  email text,
  verified_at timestamptz,
  period_start timestamptz,
  period_end timestamptz,
  created_at timestamptz not null default now());
create index if not exists sv_payments_user_idx on public.sv_payments (user_id, created_at desc);
create index if not exists sv_subscriptions_code_idx on public.sv_subscriptions (customer_code);
create table if not exists public.paystack_events (event_key text primary key, event text, created_at timestamptz not null default now());

alter table public.sv_plans enable row level security;
alter table public.sv_subscriptions enable row level security;
alter table public.sv_payments enable row level security;
alter table public.paystack_events enable row level security;
revoke all on public.sv_plans, public.paystack_events from anon, authenticated;
revoke all on public.sv_subscriptions, public.sv_payments from anon, authenticated;
grant all on public.sv_plans, public.sv_subscriptions, public.sv_payments, public.paystack_events to service_role;
-- Users can only READ their own subscription and payments. Nobody can write from the app.
grant select on public.sv_subscriptions, public.sv_payments to authenticated;
drop policy if exists sv_sub_read on public.sv_subscriptions;
create policy sv_sub_read on public.sv_subscriptions for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists sv_pay_read on public.sv_payments;
create policy sv_pay_read on public.sv_payments for select to authenticated using (user_id = auth.uid() or public.is_admin());

-- One atomic step: confirm the payment exactly once, extend the paid period, and switch the badge on.
create or replace function public.sv_apply_payment(p_user uuid, p_plan text, p_reference text, p_paystack_id bigint, p_amount int, p_currency text,
  p_email text, p_customer text, p_months int, p_kind text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare cur timestamptz; base timestamptz; fin timestamptz; st text;
begin
  insert into sv_payments (reference, user_id, plan, amount_kobo, currency, status, email, kind)
    values (p_reference, p_user, p_plan, p_amount, p_currency, 'pending', p_email, p_kind) on conflict (reference) do nothing;
  select status into st from sv_payments where reference = p_reference for update;
  if st = 'success' then return jsonb_build_object('granted', false); end if;
  select verified_until into cur from sv_subscriptions where user_id = p_user for update;
  base := greatest(now(), coalesce(cur, now()));
  fin := base + make_interval(months => p_months);
  update sv_payments set status = 'success', paystack_id = p_paystack_id, amount_kobo = p_amount, currency = p_currency,
    verified_at = now(), period_start = base, period_end = fin where reference = p_reference;
  insert into sv_subscriptions (user_id, plan, status, started_at, verified_until, next_billing, auto_renew, customer_code, last_reference, updated_at)
    values (p_user, p_plan, 'active', now(), fin, fin, true, p_customer, p_reference, now())
  on conflict (user_id) do update set
    plan = excluded.plan,
    status = case when p_kind = 'renewal' and not sv_subscriptions.auto_renew then 'non_renewing' else 'active' end,
    verified_until = excluded.verified_until,
    next_billing = case when p_kind = 'renewal' and not sv_subscriptions.auto_renew then null else excluded.verified_until end,
    auto_renew = case when p_kind = 'initial' then true else sv_subscriptions.auto_renew end,
    customer_code = coalesce(excluded.customer_code, sv_subscriptions.customer_code),
    last_reference = excluded.last_reference,
    started_at = case when sv_subscriptions.status in ('active','non_renewing','past_due') and sv_subscriptions.verified_until > now() then sv_subscriptions.started_at else now() end,
    updated_at = now();
  update profiles set verified_until = fin where id = p_user;
  return jsonb_build_object('granted', true, 'verified_until', fin);
end $$;
revoke all on function public.sv_apply_payment(uuid,text,text,bigint,int,text,text,text,int,text) from public, anon, authenticated;
grant execute on function public.sv_apply_payment(uuid,text,text,bigint,int,text,text,text,int,text) to service_role;

-- The badge itself depends on the end date (profiles.verified_until), so it disappears at expiry even if this job is delayed.
-- The job below only tidies the status label.
do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('shigo-expire-verified', '17 * * * *',
    $c$ update public.sv_subscriptions set status = 'expired', auto_renew = false, next_billing = null
        where verified_until < now() and status in ('active','non_renewing','past_due'); $c$);
exception when others then raise notice 'pg_cron could not be enabled: %', sqlerrm;
end $$;
select 'ok' as result;
