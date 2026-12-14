-- PHASE 8: Shigo Status. Additive only; safe to run more than once. Needs Phases 3 to 7.
-- Statuses last 24 hours. Nothing here is readable directly from the browser: people use safe functions, and media is private.
create table if not exists public.statuses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  pro_id uuid references public.pro_profiles(id) on delete cascade,
  kind text not null check (kind in ('text','photo','video')),
  body text not null default '' check (char_length(body) <= 500),
  bg smallint not null default 0 check (bg between 0 and 7),
  link_url text check (public.pro_url_ok(link_url)),
  media_path text,
  duration_s numeric(5,1) check (duration_s is null or (duration_s > 0 and duration_s <= 30.5)),
  audience text not null default 'friends' check (audience in ('friends','contacts','followers')),
  state text not null default 'active' check (state in ('active','removed')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours');
create index if not exists statuses_user_idx on public.statuses (user_id, created_at desc);
create index if not exists statuses_exp_idx on public.statuses (expires_at);
create table if not exists public.status_views (status_id uuid not null references public.statuses(id) on delete cascade, viewer_id uuid not null references public.profiles(id) on delete cascade, viewed_at timestamptz not null default now(), primary key (status_id, viewer_id));
create table if not exists public.status_reactions (status_id uuid not null references public.statuses(id) on delete cascade, user_id uuid not null references public.profiles(id) on delete cascade, emoji text not null, created_at timestamptz not null default now(), primary key (status_id, user_id));
alter table public.statuses enable row level security; alter table public.status_views enable row level security; alter table public.status_reactions enable row level security;
revoke all on public.statuses, public.status_views, public.status_reactions from anon, authenticated;
grant all on public.statuses, public.status_views, public.status_reactions to service_role;

-- Who may see a status: the owner; otherwise an active, unexpired status whose audience includes you, with no block either way.
create or replace function public.status_visible(s public.statuses, viewer uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select s.state = 'active' and s.expires_at > now() and viewer is not null and (
    s.user_id = viewer or (
      exists (select 1 from profiles u where u.id = s.user_id and u.account_status = 'active')
      and (s.pro_id is null or exists (select 1 from pro_public p where p.id = s.pro_id))
      and not exists (select 1 from blocked_users b where (b.blocker_id = s.user_id and b.blocked_id = viewer) or (b.blocker_id = viewer and b.blocked_id = s.user_id))
      and (
        (s.audience = 'friends' and exists (select 1 from contacts c where c.owner_id = s.user_id and c.contact_id = viewer) and exists (select 1 from contacts c where c.owner_id = viewer and c.contact_id = s.user_id))
        or (s.audience = 'contacts' and exists (select 1 from contacts c where c.owner_id = s.user_id and c.contact_id = viewer))
        or (s.audience = 'followers' and s.pro_id is not null and exists (select 1 from pro_follows f where f.pro_id = s.pro_id and f.follower_id = viewer))
      )))
$$;

-- Private media bucket: 25 MB, MP4 video and pictures. Only the owner uploads into their own folder; only people allowed to see the status can read its file.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('status-media', 'status-media', false, 26214400, array['image/jpeg','image/png','image/webp','video/mp4'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists statusmedia_insert on storage.objects;
create policy statusmedia_insert on storage.objects for insert to authenticated with check (bucket_id = 'status-media' and (storage.foldername(name))[1] = auth.uid()::text and public.is_active_user());
drop policy if exists statusmedia_read on storage.objects;
create policy statusmedia_read on storage.objects for select to authenticated using (bucket_id = 'status-media' and ((storage.foldername(name))[1] = auth.uid()::text
  or exists (select 1 from public.statuses s where s.media_path = storage.objects.name and public.status_visible(s, auth.uid()))));
drop policy if exists statusmedia_delete on storage.objects;
create policy statusmedia_delete on storage.objects for delete to authenticated using (bucket_id = 'status-media' and (storage.foldername(name))[1] = auth.uid()::text);

create or replace function public.status_post(p_kind text, p_body text, p_bg int, p_link text, p_media text, p_duration numeric, p_audience text, p_as_pro boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pid uuid; new_id uuid;
begin
  if me is null or not public.is_active_user() then raise exception 'Not allowed.'; end if;
  if p_kind not in ('text','photo','video') then raise exception 'Invalid status type.'; end if;
  if p_kind = 'text' and char_length(trim(coalesce(p_body, ''))) = 0 then raise exception 'Write something first.'; end if;
  if char_length(coalesce(p_body, '')) > 500 then raise exception 'Up to 500 characters.'; end if;
  if not public.pro_url_ok(p_link) then raise exception 'Links must start with https://'; end if;
  if p_kind <> 'text' and (p_media is null or p_media not like me::text || '/%') then raise exception 'Invalid media.'; end if;
  if p_kind = 'video' and (p_duration is null or p_duration <= 0 or p_duration > 30.5) then raise exception 'Videos can be up to 30 seconds.'; end if;
  if p_as_pro then
    if not public.pro_can_publish(me) then raise exception 'Your professional plan must be active to post as professional.'; end if;
    if p_audience <> 'followers' then raise exception 'Professional statuses go to your followers.'; end if;
    select id into pid from pro_profiles where owner_id = me;
  elsif p_audience not in ('friends','contacts') then raise exception 'Choose who can see it.'; end if;
  if (select count(*) from statuses where user_id = me and created_at > now() - interval '1 day') >= 40 then raise exception 'Daily status limit reached.'; end if;
  insert into statuses (user_id, pro_id, kind, body, bg, link_url, media_path, duration_s, audience)
    values (me, pid, p_kind, trim(coalesce(p_body, '')), greatest(0, least(7, coalesce(p_bg, 0))), nullif(p_link, ''), case when p_kind = 'text' then null else p_media end, case when p_kind = 'video' then round(p_duration, 1) end, p_audience)
    returning id into new_id;
  return new_id;
end $$;

create or replace function public.status_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s statuses%rowtype;
begin
  select * into s from statuses where id = p_id;
  if not found then raise exception 'Status not found.'; end if;
  if s.user_id <> auth.uid() and not public.has_perm('status.moderate') then raise exception 'Not allowed.'; end if;
  update statuses set state = 'removed' where id = p_id;
  if s.user_id <> auth.uid() then perform public.log_admin(s.user_id, 'status_remove', 'Status removed by moderator', jsonb_build_object('status', p_id)); end if;
end $$;

create or replace function public.status_view(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s statuses%rowtype;
begin
  select * into s from statuses where id = p_id;
  if found and s.user_id <> auth.uid() and public.status_visible(s, auth.uid()) then insert into status_views (status_id, viewer_id) values (p_id, auth.uid()) on conflict do nothing; end if;
end $$;

create or replace function public.status_react(p_id uuid, p_emoji text) returns void
language plpgsql security definer set search_path = public as $$
declare s statuses%rowtype;
begin
  select * into s from statuses where id = p_id;
  if not found or s.user_id = auth.uid() or not public.status_visible(s, auth.uid()) or not public.is_active_user() then raise exception 'Not allowed.'; end if;
  insert into status_views (status_id, viewer_id) values (p_id, auth.uid()) on conflict do nothing;
  if p_emoji is null or p_emoji = '' then delete from status_reactions where status_id = p_id and user_id = auth.uid();
  elsif p_emoji = any (array['❤️','😂','😮','😢','👍','🙏','🔥']) then
    insert into status_reactions (status_id, user_id, emoji) values (p_id, auth.uid(), p_emoji) on conflict (status_id, user_id) do update set emoji = excluded.emoji, created_at = now();
  else raise exception 'Invalid reaction.'; end if;
end $$;

create or replace function public.status_feed() returns jsonb
language sql stable security definer set search_path = public as $$
  with vis as (
    select s.id, s.user_id, s.pro_id, s.kind, s.body, s.bg, s.link_url, s.media_path, s.duration_s, s.created_at, (v.viewer_id is not null) as seen,
      (select r.emoji from status_reactions r where r.status_id = s.id and r.user_id = auth.uid()) as my_reaction
    from statuses s left join status_views v on v.status_id = s.id and v.viewer_id = auth.uid()
    where s.user_id <> auth.uid() and public.status_visible(s, auth.uid())
  ), g as (
    select vis.user_id, vis.pro_id, bool_and(vis.seen) as all_seen, max(vis.created_at) as latest,
      jsonb_agg(jsonb_build_object('id', vis.id, 'kind', vis.kind, 'body', vis.body, 'bg', vis.bg, 'link_url', vis.link_url, 'media_path', vis.media_path, 'duration_s', vis.duration_s, 'created_at', vis.created_at, 'seen', vis.seen, 'my_reaction', vis.my_reaction) order by vis.created_at) as items
    from vis group by vis.user_id, vis.pro_id)
  select coalesce(jsonb_agg(jsonb_build_object('key', coalesce(g.pro_id::text, g.user_id::text), 'is_pro', g.pro_id is not null, 'user_id', case when g.pro_id is null then g.user_id end,
      'name', coalesce(pp.display_name, u.full_name), 'handle', coalesce(pp.handle::text, u.username::text), 'avatar_url', coalesce(pp.avatar_url, u.avatar_url), 'all_seen', g.all_seen, 'latest', g.latest, 'items', g.items)
    order by g.all_seen, g.latest desc), '[]'::jsonb)
  from g join profiles u on u.id = g.user_id left join pro_public pp on pp.id = g.pro_id
$$;

create or replace function public.status_mine() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'active', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'body', s.body, 'bg', s.bg, 'link_url', s.link_url, 'media_path', s.media_path, 'duration_s', s.duration_s, 'audience', s.audience,
        'is_pro', s.pro_id is not null, 'created_at', s.created_at, 'expires_at', s.expires_at,
        'views', (select count(*) from status_views v where v.status_id = s.id), 'reactions', (select count(*) from status_reactions r where r.status_id = s.id)) order by s.created_at)
      from statuses s where s.user_id = auth.uid() and s.state = 'active' and s.expires_at > now()), '[]'::jsonb),
    'expired', coalesce((select jsonb_agg(s.media_path) from statuses s where s.user_id = auth.uid() and s.media_path is not null and (s.expires_at <= now() or s.state = 'removed')), '[]'::jsonb))
$$;

create or replace function public.status_purge_done(p_paths text[]) returns void
language sql security definer set search_path = public as $$
  update statuses set media_path = null where user_id = auth.uid() and media_path = any (p_paths) and (expires_at <= now() or state = 'removed')
$$;

create or replace function public.status_viewers(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('user_id', u.id, 'name', u.full_name, 'username', u.username, 'avatar_url', u.avatar_url, 'viewed_at', v.viewed_at, 'emoji', r.emoji) order by v.viewed_at desc), '[]'::jsonb)
  from status_views v join profiles u on u.id = v.viewer_id left join status_reactions r on r.status_id = v.status_id and r.user_id = v.viewer_id
  where v.status_id = p_id and exists (select 1 from statuses s where s.id = p_id and s.user_id = auth.uid())
$$;

revoke all on function public.status_visible(public.statuses, uuid), public.status_post(text,text,int,text,text,numeric,text,boolean), public.status_delete(uuid), public.status_view(uuid), public.status_react(uuid,text),
  public.status_feed(), public.status_mine(), public.status_purge_done(text[]), public.status_viewers(uuid) from public, anon;
grant execute on function public.status_post(text,text,int,text,text,numeric,text,boolean), public.status_delete(uuid), public.status_view(uuid), public.status_react(uuid,text),
  public.status_feed(), public.status_mine(), public.status_purge_done(text[]), public.status_viewers(uuid) to authenticated;
grant execute on function public.status_visible(public.statuses, uuid) to authenticated;

-- Hourly clean-up: expired rows are kept 7 days (so each owner's app can delete the media files), then removed.
do $c$ begin
  perform cron.schedule('shigo-status-cleanup', '17 * * * *', 'delete from public.statuses where expires_at < now() - interval ''7 days''');
exception when others then raise notice 'pg_cron not available: %', sqlerrm;
end $c$;

select to_regclass('public.statuses') as statuses, (select count(*) from storage.buckets where id = 'status-media') as status_bucket_should_be_1;
