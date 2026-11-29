-- 0013: public groups and communities (Part 2). Additive, safe to re-run. Needs 0009 to 0012 first.
alter table public.groups add column if not exists description text not null default '';
alter table public.groups add column if not exists category text not null default 'Community';
alter table public.groups add column if not exists mode text not null default 'chat';
alter table public.groups add column if not exists members_visibility text not null default 'members';
alter table public.groups add column if not exists status text not null default 'active';
alter table public.groups drop constraint if exists groups_mode_check, drop constraint if exists groups_vis_check, drop constraint if exists groups_status_check, drop constraint if exists groups_desc_check;
alter table public.groups add constraint groups_mode_check check (mode in ('chat','announce')),
  add constraint groups_vis_check check (members_visibility in ('members','admins')),
  add constraint groups_status_check check (status in ('active','suspended')),
  add constraint groups_desc_check check (char_length(description) <= 300);
alter table public.group_members drop constraint if exists group_members_role_check;
alter table public.group_members add constraint group_members_role_check check (role in ('owner','admin','moderator','member'));
alter table public.group_members add column if not exists restricted boolean not null default false;
alter table public.group_members add column if not exists joined_at timestamptz not null default now();

create table if not exists public.group_bans (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (group_id, user_id));
alter table public.group_bans enable row level security;
revoke all on public.group_bans from anon, authenticated;

-- The real member count lives in its own table, maintained by the database. It can never drift or double count.
create table if not exists public.group_counts (group_id uuid primary key references public.groups(id) on delete cascade, member_count int not null default 0);
alter table public.group_counts enable row level security;
drop policy if exists counts_read on public.group_counts;
create policy counts_read on public.group_counts for select to authenticated using (true);
grant select on public.group_counts to authenticated;
create or replace function public.recount_group() returns trigger language plpgsql security definer set search_path = public as $$
declare gid uuid := coalesce(new.group_id, old.group_id);
begin
  if exists (select 1 from groups where id = gid) then
    insert into group_counts (group_id, member_count) values (gid, (select count(*) from group_members where group_id = gid))
    on conflict (group_id) do update set member_count = excluded.member_count;
  end if;
  return null;
end $$;
drop trigger if exists recount_group_trg on public.group_members;
create trigger recount_group_trg after insert or delete on public.group_members for each row execute function public.recount_group();
insert into public.group_counts (group_id, member_count) select g.id, (select count(*) from public.group_members m where m.group_id = g.id) from public.groups g on conflict (group_id) do update set member_count = excluded.member_count;

-- Visibility. Anyone signed in can see active groups' PUBLIC fields. The owner id is never readable by users.
drop policy if exists groups_read on public.groups;
create policy groups_read on public.groups for select to authenticated using (status = 'active' or public.is_admin() or public.is_conversation_member(conversation_id));
revoke select, update on public.groups from authenticated;
grant select (id, conversation_id, name, avatar_url, description, category, mode, members_visibility, status, created_at) on public.groups to authenticated;
drop policy if exists gmembers_read on public.group_members;
drop policy if exists gm_own on public.group_members;
create policy gm_own on public.group_members for select to authenticated using (user_id = auth.uid());
-- Inside a group conversation you can only see your own membership row; the member list is served by a rule-checked function.
create or replace function public.is_group_conversation(cid uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from conversations where id = cid and kind = 'group') $$;
drop policy if exists members_read on public.conversation_members;
create policy members_read on public.conversation_members for select to authenticated
  using (user_id = auth.uid() or (public.is_conversation_member(conversation_id) and not public.is_group_conversation(conversation_id)));

create or replace function public.group_rank(gid uuid, who uuid) returns int language sql stable security definer set search_path = public as
$$ select coalesce((select case role when 'owner' then 4 when 'admin' then 3 when 'moderator' then 2 else 1 end from group_members where group_id = gid and user_id = who), 0) $$;

-- Posting rules enforced by the database: announcement groups only let owner, admins and moderators post.
create or replace function public.can_message(cid uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare k text; g groups%rowtype; r text; rs boolean;
begin
  if not public.is_conversation_member(cid) or not public.is_active_user() then return false; end if;
  select kind into k from conversations where id = cid;
  if k = 'group' then
    select * into g from groups where conversation_id = cid;
    if not found or g.status <> 'active' then return false; end if;
    select role, restricted into r, rs from group_members where group_id = g.id and user_id = auth.uid();
    if r is null or rs then return false; end if;
    if g.mode = 'announce' and r not in ('owner','admin','moderator') then return false; end if;
    return true;
  end if;
  return not exists (select 1 from conversation_members cm
    join blocked_users b on (b.blocker_id = cm.user_id and b.blocked_id = auth.uid()) or (b.blocker_id = auth.uid() and b.blocked_id = cm.user_id)
    where cm.conversation_id = cid and cm.user_id <> auth.uid());
end $$;
-- Everyone in a group (even in announcement mode) can react to posts.
create or replace function public.can_react(cid uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare k text; g groups%rowtype; r text; rs boolean;
begin
  if not public.is_conversation_member(cid) or not public.is_active_user() then return false; end if;
  select kind into k from conversations where id = cid;
  if k = 'group' then
    select * into g from groups where conversation_id = cid;
    if not found or g.status <> 'active' then return false; end if;
    select role, restricted into r, rs from group_members where group_id = g.id and user_id = auth.uid();
    return r is not null and not rs;
  end if;
  return public.can_message(cid);
end $$;
drop policy if exists react_write on public.message_reactions;
create policy react_write on public.message_reactions for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.messages m where m.id = message_id and public.can_react(m.conversation_id)));

-- Group chats do not create one notification row per member per message (keeps large groups fast).
create or replace function public.notify_new_message() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from conversations where id = new.conversation_id and kind = 'group') then return new; end if;
  insert into notifications (user_id, type, payload)
  select cm.user_id, 'message', jsonb_build_object('conversation_id', new.conversation_id, 'message_id', new.id, 'sender_id', new.sender_id)
  from conversation_members cm
  where cm.conversation_id = new.conversation_id and cm.user_id <> new.sender_id
    and not exists (select 1 from blocked_users b where b.blocker_id = cm.user_id and b.blocked_id = new.sender_id);
  return new;
end $$;

-- ---- Rule-checked actions ----
create or replace function public.create_group(p_name text, p_description text, p_category text, p_mode text, p_visibility text) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); cid uuid; gid uuid;
begin
  if me is null or not public.is_active_user() then raise exception 'Not allowed.'; end if;
  if char_length(trim(coalesce(p_name,''))) < 3 or char_length(trim(p_name)) > 60 then raise exception 'Group name must be 3 to 60 characters.'; end if;
  if p_mode not in ('chat','announce') or p_visibility not in ('members','admins') then raise exception 'Invalid settings.'; end if;
  if (select count(*) from groups where owner_id = me and created_at > now() - interval '1 day') >= 5 then raise exception 'You can create up to 5 groups per day.'; end if;
  insert into conversations (kind, created_by) values ('group', me) returning id into cid;
  insert into groups (conversation_id, name, description, category, mode, members_visibility, owner_id)
    values (cid, trim(p_name), left(trim(coalesce(p_description,'')), 300), coalesce(nullif(left(trim(coalesce(p_category,'')), 40), ''), 'Community'), p_mode, p_visibility, me) returning id into gid;
  insert into group_members (group_id, user_id, role) values (gid, me, 'owner');
  insert into conversation_members (conversation_id, user_id) values (cid, me);
  return gid;
end $$;

create or replace function public.join_group(p_gid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare g groups%rowtype;
begin
  if auth.uid() is null or not public.is_active_user() then raise exception 'Not allowed.'; end if;
  select * into g from groups where id = p_gid;
  if not found or g.status <> 'active' then raise exception 'This group is not available.'; end if;
  if exists (select 1 from group_bans where group_id = p_gid and user_id = auth.uid()) then raise exception 'You can’t join this group.'; end if;
  insert into group_members (group_id, user_id, role) values (p_gid, auth.uid(), 'member') on conflict do nothing;
  insert into conversation_members (conversation_id, user_id) values (g.conversation_id, auth.uid()) on conflict do nothing;
end $$;

create or replace function public.leave_group(p_gid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if public.group_rank(p_gid, auth.uid()) = 4 then raise exception 'The owner can’t leave. Delete the group instead.'; end if;
  select conversation_id into cid from groups where id = p_gid;
  delete from group_members where group_id = p_gid and user_id = auth.uid();
  delete from conversation_members where conversation_id = cid and user_id = auth.uid();
end $$;

create or replace function public.update_group(p_gid uuid, p_name text, p_description text, p_category text, p_mode text, p_visibility text, p_avatar text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin() or public.group_rank(p_gid, auth.uid()) >= 3) then raise exception 'Not allowed.'; end if;
  if char_length(trim(coalesce(p_name,''))) < 3 or char_length(trim(p_name)) > 60 then raise exception 'Group name must be 3 to 60 characters.'; end if;
  if p_mode not in ('chat','announce') or p_visibility not in ('members','admins') then raise exception 'Invalid settings.'; end if;
  if p_avatar is not null and p_avatar not like 'https://mznjcnclnexfvdsmzrnj.supabase.co/storage/v1/object/public/avatars/%' then raise exception 'Invalid photo.'; end if;
  update groups set name = trim(p_name), description = left(trim(coalesce(p_description,'')), 300), category = coalesce(nullif(left(trim(coalesce(p_category,'')), 40), ''), 'Community'),
    mode = p_mode, members_visibility = p_visibility, avatar_url = coalesce(p_avatar, avatar_url) where id = p_gid;
end $$;

create or replace function public.set_member_role(p_gid uuid, p_uid uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare me int := public.group_rank(p_gid, auth.uid()); tg int := public.group_rank(p_gid, p_uid);
begin
  if p_role not in ('admin','moderator','member') then raise exception 'Invalid role.'; end if;
  if tg = 0 or tg = 4 then raise exception 'That role can’t be changed.'; end if;
  if not (public.is_admin() or me = 4 or (me = 3 and tg < 3 and p_role in ('moderator','member'))) then raise exception 'Not allowed.'; end if;
  update group_members set role = p_role where group_id = p_gid and user_id = p_uid;
end $$;

create or replace function public.set_member_restricted(p_gid uuid, p_uid uuid, p_flag boolean) returns void
language plpgsql security definer set search_path = public as $$
declare me int := public.group_rank(p_gid, auth.uid()); tg int := public.group_rank(p_gid, p_uid);
begin
  if tg = 0 or tg = 4 then raise exception 'That member can’t be restricted.'; end if;
  if not (public.is_admin() or (me >= 2 and me > tg)) then raise exception 'Not allowed.'; end if;
  update group_members set restricted = p_flag where group_id = p_gid and user_id = p_uid;
end $$;

create or replace function public.remove_member(p_gid uuid, p_uid uuid, p_ban boolean) returns void
language plpgsql security definer set search_path = public as $$
declare me int := public.group_rank(p_gid, auth.uid()); tg int := public.group_rank(p_gid, p_uid); cid uuid;
begin
  if tg = 0 then raise exception 'That person is not in the group.'; end if;
  if tg = 4 then raise exception 'The group owner cannot be removed.'; end if;
  if not (public.is_admin() or (me >= 2 and me > tg)) then raise exception 'Not allowed.'; end if;
  select conversation_id into cid from groups where id = p_gid;
  delete from group_members where group_id = p_gid and user_id = p_uid;
  delete from conversation_members where conversation_id = cid and user_id = p_uid;
  if p_ban then insert into group_bans (group_id, user_id) values (p_gid, p_uid) on conflict do nothing; end if;
end $$;

create or replace function public.add_member(p_gid uuid, p_username text) returns void
language plpgsql security definer set search_path = public as $$
declare me int := public.group_rank(p_gid, auth.uid()); uid2 uuid; cid uuid;
begin
  if not (public.is_admin() or me >= 2) then raise exception 'Not allowed.'; end if;
  select id into uid2 from profiles where username = lower(trim(p_username)) and account_status = 'active';
  if uid2 is null then raise exception 'That username was not found.'; end if;
  if public.has_blocked_me(uid2) then raise exception 'You can’t add that person.'; end if;
  select conversation_id into cid from groups where id = p_gid;
  delete from group_bans where group_id = p_gid and user_id = uid2;
  insert into group_members (group_id, user_id, role) values (p_gid, uid2, 'member') on conflict do nothing;
  insert into conversation_members (conversation_id, user_id) values (cid, uid2) on conflict do nothing;
end $$;

create or replace function public.delete_group(p_gid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare cid uuid; own uuid;
begin
  select conversation_id, owner_id into cid, own from groups where id = p_gid;
  if not found then raise exception 'Group not found.'; end if;
  if not (own = auth.uid() or public.is_admin()) then raise exception 'Not allowed.'; end if;
  delete from conversations where id = cid;
end $$;

-- Member list: shown only where the group allows it. The creator is shown as an ordinary admin to members.
create or replace function public.group_members_list(p_gid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g groups%rowtype; me int := public.group_rank(p_gid, auth.uid()); adm boolean := public.is_admin();
begin
  select * into g from groups where id = p_gid;
  if not found then raise exception 'Group not found.'; end if;
  if not (adm or me >= 2 or (me >= 1 and g.members_visibility = 'members')) then raise exception 'The member list is private.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'full_name', p.full_name, 'username', p.username, 'avatar_url', p.avatar_url, 'badge', p.badge,
      'role', case when m.role = 'owner' and not (me = 4 or adm) then 'admin' else m.role end, 'restricted', m.restricted)
      order by case m.role when 'owner' then 0 when 'admin' then 1 when 'moderator' then 2 else 3 end, p.full_name)
    from group_members m join profiles p on p.id = m.user_id where m.group_id = p_gid and p.account_status <> 'banned'), '[]'::jsonb);
end $$;

create or replace function public.group_delete_message(p_mid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare cid uuid; gid uuid; mp text;
begin
  select conversation_id, media_path into cid, mp from messages where id = p_mid;
  select id into gid from groups where conversation_id = cid;
  if gid is null then raise exception 'Not a group message.'; end if;
  if not (public.is_admin() or public.group_rank(gid, auth.uid()) >= 2) then raise exception 'Not allowed.'; end if;
  if mp is not null then insert into media_trash (path) values (mp) on conflict do nothing; end if;
  update messages set deleted_at = now(), body = 'Deleted message', media_path = null where id = p_mid;
end $$;

revoke all on function public.create_group(text,text,text,text,text), public.join_group(uuid), public.leave_group(uuid),
  public.update_group(uuid,text,text,text,text,text,text), public.set_member_role(uuid,uuid,text), public.set_member_restricted(uuid,uuid,boolean),
  public.remove_member(uuid,uuid,boolean), public.add_member(uuid,text), public.delete_group(uuid), public.group_members_list(uuid), public.group_delete_message(uuid) from public, anon;
grant execute on function public.create_group(text,text,text,text,text), public.join_group(uuid), public.leave_group(uuid),
  public.update_group(uuid,text,text,text,text,text,text), public.set_member_role(uuid,uuid,text), public.set_member_restricted(uuid,uuid,boolean),
  public.remove_member(uuid,uuid,boolean), public.add_member(uuid,text), public.delete_group(uuid), public.group_members_list(uuid), public.group_delete_message(uuid) to authenticated;

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'group_counts') then
    alter publication supabase_realtime add table public.group_counts;
  end if;
end $$;
select count(*) as groups_so_far from public.groups;
