-- 0017: verification requests from users, and a count of them for the founder dashboard. Safe to run more than once.
alter table public.support_tickets drop constraint if exists support_tickets_kind_check;
alter table public.support_tickets add constraint support_tickets_kind_check check (kind in ('report_user','complaint','appeal','other','verification'));

create or replace function public.create_ticket(p_kind text, p_subject text, p_body text, p_reported text, p_category text) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid; tid uuid;
begin
  if me is null then raise exception 'Please sign in.'; end if;
  if (select count(*) from support_tickets where user_id = me and created_at > now() - interval '1 day') >= 5 then
    raise exception 'Too many requests today. Please try again tomorrow.'; end if;
  if p_kind = 'verification' then
    if me = public.founder_id() or exists (select 1 from profiles where id = me and badge is not null) then raise exception 'Your account is already verified.'; end if;
    if exists (select 1 from support_tickets where user_id = me and kind = 'verification' and status in ('open','in_progress','waiting_user')) then
      raise exception 'You already have a verification request open.'; end if;
  end if;
  if coalesce(trim(p_reported), '') <> '' then
    select id into rid from profiles where username = lower(trim(p_reported));
    if rid is null then raise exception 'That username was not found.'; end if;
    if rid = me then raise exception 'You cannot report yourself.'; end if;
  end if;
  if p_kind = 'report_user' and rid is null then raise exception 'Enter the username you are reporting.'; end if;
  insert into support_tickets (user_id, kind, subject, reported_user_id, category) values (me, p_kind, trim(p_subject), rid, nullif(left(trim(coalesce(p_category,'')), 60), '')) returning id into tid;
  insert into support_messages (ticket_id, sender_id, staff, body) values (tid, me, false, trim(p_body));
  return tid;
end $$;

create or replace function public.admin_stats() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not allowed.'; end if;
  return jsonb_build_object(
    'users', (select count(*) from profiles),
    'active', (select count(*) from profiles where account_status = 'active' or (account_status = 'suspended' and suspended_until < now())),
    'suspended', (select count(*) from profiles where account_status = 'suspended' and suspended_until >= now()),
    'banned', (select count(*) from profiles where account_status = 'banned'),
    'reports', (select count(*) from support_tickets where kind = 'report_user' and status in ('open','in_progress','waiting_user')),
    'tickets', (select count(*) from support_tickets where kind in ('complaint','other') and status in ('open','in_progress','waiting_user')),
    'appeals', (select count(*) from support_tickets where kind = 'appeal' and status in ('open','in_progress','waiting_user')),
    'verifications', (select count(*) from support_tickets where kind = 'verification' and status in ('open','in_progress','waiting_user')),
    'verified', (select count(*) from profiles where badge is not null));
end $$;
select 'ok' as result;
