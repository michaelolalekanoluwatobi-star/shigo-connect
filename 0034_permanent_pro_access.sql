-- 0034 (STEP 2): permanent, free Shigo Professional for ONE ordinary account: username MichaelOlalekan, display name Michael Olalekan.
-- Run STEP 1 first and confirm it shows the right ordinary account. This is NOT founder access and never touches the founder account.
-- Safety: it acts only if exactly ONE profile has that username AND that display name AND is not the founder. Otherwise it stops and changes nothing.
-- It resolves that account's user UUID once; everything it writes is keyed by that UUID.
-- It does NOT touch Shigo Verified, Paystack, prices, other users, or any existing function.
--
-- UNDO (only if ever needed): drop trigger pro_permanent_guard_trg on public.pro_subscriptions;
--   delete from public.pro_permanent_access where user_id = '<the uuid>';
--   update public.pro_subscriptions set plan = null, status = 'expired', pro_until = now() where user_id = '<the uuid>';
--   update public.profiles set pro_until = now() where id = '<the uuid>';

create table if not exists public.pro_permanent_access (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  reason text not null,
  granted_by uuid,
  granted_at timestamptz not null default now());
alter table public.pro_permanent_access enable row level security;      -- no policies: not readable or writable from the app
revoke all on public.pro_permanent_access from anon, authenticated;
grant all on public.pro_permanent_access to service_role;

do $$
declare t uuid; n int; pid uuid; far timestamptz := timestamptz '2999-12-31 23:59:59+00';
begin
  select count(*) into n from public.profiles where username = 'michaelolalekan'::citext and lower(trim(full_name)) = 'michael olalekan';
  if n = 0 then raise exception 'No account has username MichaelOlalekan with the name Michael Olalekan. Nothing was changed.'; end if;
  if n > 1 then raise exception 'More than one account matched. Nothing was changed.'; end if;
  select id into t from public.profiles where username = 'michaelolalekan'::citext and lower(trim(full_name)) = 'michael olalekan';
  if t is null or t = public.founder_id() then raise exception 'That is the founder account, or no account was found. Nothing was changed.'; end if;

  insert into public.pro_permanent_access (user_id, reason, granted_by) values (t, 'Complimentary permanent Shigo Professional access', public.founder_id())
  on conflict (user_id) do nothing;

  insert into public.pro_subscriptions (user_id, plan, status, started_at, pro_until, next_billing, auto_renew, updated_at)
  values (t, 'complimentary', 'active', now(), far, null, false, now())
  on conflict (user_id) do update set plan = 'complimentary', status = 'active', pro_until = far, next_billing = null, auto_renew = false, updated_at = now();   -- Paystack codes already on the row are kept
  update public.profiles set pro_until = far where id = t;      -- verified_until is not touched

  -- If this account has already applied for Professional and is waiting, approve it (same effect as the founder tapping Approve). Rejected or suspended accounts are never overridden.
  update public.pro_applications set status = 'approved', reviewer_note = 'Permanent access granted by the founder.', reviewed_by = public.founder_id(), reviewed_at = now(), updated_at = now()
   where id = (select id from public.pro_applications where user_id = t and status in ('pending','more_info') order by submitted_at desc limit 1)
  returning pro_id into pid;
  if pid is not null then
    update public.pro_profiles set verification_status = 'approved', updated_at = now() where id = pid;
    insert into public.notifications (user_id, type, payload) values (t, 'professional', jsonb_build_object('event', 'approved', 'note', 'Your Shigo Professional access is active.'));
  end if;
  insert into public.moderation_log (admin_id, target_id, action, reason, details)
  values (public.founder_id(), t, 'pro_permanent_access', 'Complimentary permanent Shigo Professional access', jsonb_build_object('approved_application', pid is not null));
end $$;

-- Keeps it permanent: a webhook, renewal, the hourly expiry job or an edit cannot shorten or expire this row.
-- It acts only on rows whose plan is 'complimentary' AND whose user is in pro_permanent_access. Deleting the account still works normally.
create or replace function public.pro_permanent_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.plan = 'complimentary' and exists (select 1 from public.pro_permanent_access a where a.user_id = old.user_id) then
    new.plan := 'complimentary'; new.status := 'active'; new.pro_until := timestamptz '2999-12-31 23:59:59+00';
    new.next_billing := null; new.auto_renew := false;
  end if;
  return new;
end $$;
revoke all on function public.pro_permanent_guard() from public, anon, authenticated;
drop trigger if exists pro_permanent_guard_trg on public.pro_subscriptions;
create trigger pro_permanent_guard_trg before update on public.pro_subscriptions for each row execute function public.pro_permanent_guard();

-- Evidence.
select u.id as user_uuid, u.username::text as username, u.full_name, au.email,
       s.plan, s.status, s.pro_until, pp.verification_status as professional_profile_status,
       public.pro_can_publish(u.id) as can_publish_now,
       u.verified_until as shigo_verified_until_unchanged,
       (select count(*) from public.pro_permanent_access) as permanent_accounts_should_be_1,
       (select plan from public.pro_subscriptions where user_id = public.founder_id()) as founder_plan_unchanged
from public.profiles u
join auth.users au on au.id = u.id
left join public.pro_subscriptions s on s.user_id = u.id
left join public.pro_profiles pp on pp.owner_id = u.id
where u.id = (select user_id from public.pro_permanent_access order by granted_at desc limit 1);
