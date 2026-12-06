-- PHASE 3, PART B: separate Professional entitlement + billing tables, mode setting, safe public view, mutual-friends check.
-- Run PART A first. Additive only. The existing Shigo Verified tables (sv_*), its function, Paystack and webhooks are NOT touched.

-- ===== 0023: Professional billing, completely separate from Shigo Verified =====
alter table public.profiles add column if not exists pro_until timestamptz;   -- Professional paid-until date. profiles.verified_until stays Verified-only.
grant select (pro_until) on public.profiles to authenticated;

create table if not exists public.pro_plans (
  mode text not null check (mode in ('test','live')),
  key text not null check (key in ('monthly','quarterly','yearly')),
  code text not null,
  created_at timestamptz not null default now(),
  primary key (mode, key));
create table if not exists public.pro_subscriptions (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  plan text,
  status text not null default 'inactive' check (status in ('inactive','active','non_renewing','past_due','expired','cancelled')),
  started_at timestamptz,
  pro_until timestamptz,
  next_billing timestamptz,
  auto_renew boolean not null default false,
  customer_code text,
  subscription_code text,
  last_reference text,
  updated_at timestamptz not null default now());
create table if not exists public.pro_payments (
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
  mode text not null default 'test' check (mode in ('test','live')),
  verified_at timestamptz,
  period_start timestamptz,
  period_end timestamptz,
  created_at timestamptz not null default now());
create index if not exists pro_payments_user_idx on public.pro_payments (user_id, created_at desc);
create index if not exists pro_subscriptions_code_idx on public.pro_subscriptions (customer_code);

alter table public.pro_plans enable row level security;
alter table public.pro_subscriptions enable row level security;
alter table public.pro_payments enable row level security;
revoke all on public.pro_plans, public.pro_subscriptions, public.pro_payments from anon, authenticated;
grant all on public.pro_plans, public.pro_subscriptions, public.pro_payments to service_role;
grant select on public.pro_subscriptions, public.pro_payments to authenticated;
drop policy if exists pro_sub_read on public.pro_subscriptions;
create policy pro_sub_read on public.pro_subscriptions for select to authenticated using (user_id = auth.uid() or public.has_perm('payments.view'));
drop policy if exists pro_pay_read on public.pro_payments;
create policy pro_pay_read on public.pro_payments for select to authenticated using (user_id = auth.uid() or public.has_perm('payments.view'));

-- One atomic step, same safety as the Shigo Verified one: confirm a payment exactly once, extend ONLY the Professional date.
create or replace function public.pro_apply_payment(p_user uuid, p_plan text, p_reference text, p_paystack_id bigint, p_amount int, p_currency text,
  p_email text, p_customer text, p_months int, p_kind text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare cur timestamptz; base timestamptz; fin timestamptz; st text;
begin
  insert into pro_payments (reference, user_id, plan, amount_kobo, currency, status, email, kind)
    values (p_reference, p_user, p_plan, p_amount, p_currency, 'pending', p_email, p_kind) on conflict (reference) do nothing;
  select status into st from pro_payments where reference = p_reference for update;
  if st = 'success' then return jsonb_build_object('granted', false); end if;
  select pro_until into cur from pro_subscriptions where user_id = p_user for update;
  base := greatest(now(), coalesce(cur, now()));
  fin := base + make_interval(months => p_months);
  update pro_payments set status = 'success', paystack_id = p_paystack_id, amount_kobo = p_amount, currency = p_currency,
    verified_at = now(), period_start = base, period_end = fin where reference = p_reference;
  insert into pro_subscriptions (user_id, plan, status, started_at, pro_until, next_billing, auto_renew, customer_code, last_reference, updated_at)
    values (p_user, p_plan, 'active', now(), fin, fin, true, p_customer, p_reference, now())
  on conflict (user_id) do update set
    plan = excluded.plan,
    status = case when p_kind = 'renewal' and not pro_subscriptions.auto_renew then 'non_renewing' else 'active' end,
    pro_until = excluded.pro_until,
    next_billing = case when p_kind = 'renewal' and not pro_subscriptions.auto_renew then null else excluded.pro_until end,
    auto_renew = case when p_kind = 'initial' then true else pro_subscriptions.auto_renew end,
    customer_code = coalesce(excluded.customer_code, pro_subscriptions.customer_code),
    last_reference = excluded.last_reference,
    started_at = case when pro_subscriptions.status in ('active','non_renewing','past_due') and pro_subscriptions.pro_until > now() then pro_subscriptions.started_at else now() end,
    updated_at = now();
  update profiles set pro_until = fin where id = p_user;
  return jsonb_build_object('granted', true, 'pro_until', fin);
end $$;
revoke all on function public.pro_apply_payment(uuid,text,text,bigint,int,text,text,text,int,text) from public, anon, authenticated;
grant execute on function public.pro_apply_payment(uuid,text,text,bigint,int,text,text,text,int,text) to service_role;

-- Can this person publish professional content right now? Approved + paid + not suspended + publishing not disabled + account active.
create or replace function public.pro_can_publish(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from pro_profiles p join pro_subscriptions s on s.user_id = p.owner_id join profiles u on u.id = p.owner_id
    where p.owner_id = uid and p.verification_status = 'approved' and not p.publishing_disabled and s.pro_until > now()
      and (u.account_status = 'active' or (u.account_status = 'suspended' and u.suspended_until < now())))
$$;
revoke all on function public.pro_can_publish(uuid) from public, anon;
grant execute on function public.pro_can_publish(uuid) to authenticated;

-- Public face of a professional: no owner id, no payment details. The red badge needs approval AND an active paid period (payment alone never grants it).
create or replace view public.pro_public as
select p.id, p.handle::text as handle, p.display_name, p.category, p.bio, p.location, p.website, p.portfolio_url, p.contact_info, p.services,
       p.avatar_url, p.cover_url, p.created_at,
       (p.verification_status = 'approved' and coalesce(s.pro_until, 'epoch'::timestamptz) > now()) as badge_active
from public.pro_profiles p left join public.pro_subscriptions s on s.user_id = p.owner_id
where p.verification_status = 'approved';
revoke all on public.pro_public from anon, authenticated;
grant select on public.pro_public to authenticated;

-- Everything the owner needs about their own professional account, in one call.
create or replace function public.my_pro() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('profile', to_jsonb(p) - 'owner_id',
    'application', (select to_jsonb(a) - 'reviewed_by' from pro_applications a where a.pro_id = p.id order by a.submitted_at desc limit 1),
    'subscription', (select to_jsonb(s) - 'customer_code' - 'subscription_code' from pro_subscriptions s where s.user_id = p.owner_id),
    'can_publish', public.pro_can_publish(p.owner_id))
  from pro_profiles p where p.owner_id = auth.uid()
$$;
revoke all on function public.my_pro() from public, anon;
grant execute on function public.my_pro() to authenticated;

-- Status label tidy-up (display only; the date is the real boundary).
do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('shigo-expire-pro', '23 * * * *',
    $c$ update public.pro_subscriptions set status = 'expired', auto_renew = false, next_billing = null
        where pro_until < now() and status in ('active','non_renewing','past_due'); $c$);
exception when others then raise notice 'pg_cron could not be enabled: %', sqlerrm;
end $$;

-- ===== 0024: Personal / Professional mode =====
alter table public.user_settings add column if not exists active_mode text not null default 'personal';
alter table public.user_settings drop constraint if exists user_settings_active_mode_check;
alter table public.user_settings add constraint user_settings_active_mode_check check (active_mode in ('personal','professional'));
-- Professional mode is only possible for an approved account. A suspended or revoked account falls back to personal automatically.
create or replace function public.my_mode() returns text
language sql stable security definer set search_path = public as $$
  select case when s.active_mode = 'professional' and exists (select 1 from pro_profiles p where p.owner_id = auth.uid() and p.verification_status = 'approved')
              then 'professional' else 'personal' end
  from user_settings s where s.user_id = auth.uid()
$$;
create or replace function public.set_mode(p_mode text) returns text
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  if p_mode not in ('personal', 'professional') then raise exception 'Invalid mode.'; end if;
  if p_mode = 'professional' and not exists (select 1 from pro_profiles where owner_id = auth.uid() and verification_status = 'approved') then
    raise exception 'Professional mode isn’t available for your account.'; end if;
  update user_settings set active_mode = p_mode where user_id = auth.uid();
  return p_mode;
end $$;
revoke all on function public.my_mode(), public.set_mode(text) from public, anon;
grant execute on function public.my_mode(), public.set_mode(text) to authenticated;

-- ===== 0025: Friends = mutual contacts (both people saved each other, neither has blocked the other) =====
create index if not exists contacts_reverse_idx on public.contacts (contact_id, owner_id);
-- Only answers for pairs that include the caller, so nobody can probe other people's relationships.
create or replace function public.is_friend(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() in (a, b) and a <> b
     and exists (select 1 from contacts where owner_id = a and contact_id = b)
     and exists (select 1 from contacts where owner_id = b and contact_id = a)
     and not exists (select 1 from blocked_users x where (x.blocker_id = a and x.blocked_id = b) or (x.blocker_id = b and x.blocked_id = a))
$$;
create or replace function public.my_friends() returns setof uuid
language sql stable security definer set search_path = public as $$
  select c.contact_id from contacts c
  where c.owner_id = auth.uid()
    and exists (select 1 from contacts r where r.owner_id = c.contact_id and r.contact_id = c.owner_id)
    and not exists (select 1 from blocked_users x where (x.blocker_id = c.owner_id and x.blocked_id = c.contact_id) or (x.blocker_id = c.contact_id and x.blocked_id = c.owner_id))
$$;
revoke all on function public.is_friend(uuid, uuid), public.my_friends() from public, anon;
grant execute on function public.is_friend(uuid, uuid), public.my_friends() to authenticated;

select (select count(*) from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='pro_until') as pro_until_column_should_be_1,
       to_regclass('public.pro_public') as public_view,
       (select count(*) from public.sv_subscriptions) as verified_rows_untouched;
