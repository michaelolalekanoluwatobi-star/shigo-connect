-- 0033: permanent, free Shigo Professional access for the FOUNDER account only.
-- The account is found through the existing platform_founder table (founder_id()), which stores the founder's immutable user UUID.
-- It never matches by name or username. If no founder is set, this script stops and changes nothing.
-- It does NOT touch Shigo Verified (profiles.verified_until, sv_* tables), Paystack, other users' rows, or any existing function.
--
-- How it works: Shigo Professional is active when the person has an APPROVED professional profile and a row in pro_subscriptions
-- whose pro_until is in the future. This script gives the founder that one row, with a date far in the future (31 Dec 2999) and
-- plan = 'founder' (no Paystack codes). Every existing check (pro_can_publish, the red badge view, my_pro, the app screens) then works unchanged.
--
-- UNDO (only if ever needed): drop trigger pro_founder_guard_trg on public.pro_subscriptions;
--   then: update public.pro_subscriptions set plan = null, status = 'expired', pro_until = now() where user_id = public.founder_id();
--         update public.profiles set pro_until = now() where id = public.founder_id();

do $$
declare f uuid := public.founder_id();
begin
  if f is null then raise exception 'No founder account is set (platform_founder is empty). Nothing was changed.'; end if;
  if not exists (select 1 from public.profiles where id = f) then raise exception 'The founder profile was not found. Nothing was changed.'; end if;

  insert into public.pro_subscriptions (user_id, plan, status, started_at, pro_until, next_billing, auto_renew, updated_at)
  values (f, 'founder', 'active', now(), timestamptz '2999-12-31 23:59:59+00', null, false, now())
  on conflict (user_id) do update set
    plan = 'founder', status = 'active', pro_until = timestamptz '2999-12-31 23:59:59+00',
    next_billing = null, auto_renew = false, updated_at = now();     -- Paystack customer/subscription codes and the last reference are left exactly as they were

  update public.profiles set pro_until = timestamptz '2999-12-31 23:59:59+00' where id = f;   -- verified_until is not touched
end $$;

-- Keeps it permanent: nothing (a webhook, a renewal, the hourly expiry job, an admin edit) can shorten, expire or delete the founder's row.
-- It only ever acts on the founder's own row, and only when that row's plan is 'founder'.
create or replace function public.pro_founder_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.plan = 'founder' and old.user_id = public.founder_id() then
    if tg_op = 'DELETE' then raise exception 'Founder access cannot be removed.'; end if;
    new.plan := 'founder'; new.status := 'active'; new.pro_until := timestamptz '2999-12-31 23:59:59+00';
    new.next_billing := null; new.auto_renew := false;
    return new;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke all on function public.pro_founder_guard() from public, anon, authenticated;
drop trigger if exists pro_founder_guard_trg on public.pro_subscriptions;
create trigger pro_founder_guard_trg before update or delete on public.pro_subscriptions
  for each row execute function public.pro_founder_guard();

-- Evidence. Check the first two columns are YOU. professional_profile_status is empty until you apply (see the instructions).
select u.full_name, u.username::text as username, f.id as founder_uuid,
       s.plan, s.status, s.pro_until,
       pp.verification_status as professional_profile_status,
       public.pro_can_publish(f.id) as can_publish_now,
       u.verified_until as shigo_verified_until_unchanged,
       (select count(*) from public.pro_subscriptions where plan = 'founder') as founder_rows_should_be_1
from (select public.founder_id() as id) f
join public.profiles u on u.id = f.id
left join public.pro_subscriptions s on s.user_id = f.id
left join public.pro_profiles pp on pp.owner_id = f.id;
