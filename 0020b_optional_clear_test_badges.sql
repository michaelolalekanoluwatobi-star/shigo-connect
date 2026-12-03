-- OPTIONAL. Run only when you want to remove badges that were granted by TEST payments, so only real live payments keep a badge.
-- It does not touch accounts that have a real live payment, the official badges you award, chats, or any account data.
update public.profiles set verified_until = null
 where id in (select user_id from public.sv_payments where mode = 'test' and status = 'success' and user_id is not null)
   and id not in (select user_id from public.sv_payments where mode = 'live' and status = 'success' and user_id is not null);
update public.sv_subscriptions set status = 'cancelled', auto_renew = false, next_billing = null, verified_until = null, updated_at = now()
 where user_id in (select user_id from public.sv_payments where mode = 'test' and status = 'success' and user_id is not null)
   and user_id not in (select user_id from public.sv_payments where mode = 'live' and status = 'success' and user_id is not null);
select count(*) as accounts_with_active_verified from public.profiles where verified_until > now();
