-- STEP 1 (READ-ONLY, changes nothing): find the account with username MichaelOlalekan.
-- Shigo stores usernames in lowercase, so MichaelOlalekan appears as michaelolalekan.
-- You should see TWO rows: the founder account (is_founder_account = true, do not use) and the ordinary account (is_founder_account = false).
select u.id as user_uuid, u.username::text as username, u.full_name, au.email, u.account_status, u.created_at::date as created,
       (u.id = public.founder_id()) as is_founder_account,
       pp.verification_status as professional_status, s.plan as current_plan, s.pro_until
from public.profiles u
join auth.users au on au.id = u.id
left join public.pro_profiles pp on pp.owner_id = u.id
left join public.pro_subscriptions s on s.user_id = u.id
where u.username = 'michaelolalekan'::citext or lower(trim(u.full_name)) = 'michael olalekan'
order by (u.username = 'michaelolalekan'::citext) desc, u.created_at;
