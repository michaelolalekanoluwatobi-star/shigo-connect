-- PHASE 7: Shigo Feed. Additive only; safe to run more than once. Needs Phases 3 to 6.
-- No table here is readable directly from the browser. People read through safe views and call rule-checked functions.
create table if not exists public.feed_posts (
  id uuid primary key default gen_random_uuid(),
  pro_id uuid not null references public.pro_profiles(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null default 'text' check (kind in ('text','image','product','service','announcement','portfolio','update')),
  body text not null default '' check (char_length(body) <= 2000),
  hashtags text[] not null default '{}' check (cardinality(hashtags) <= 10),
  link_url text check (public.pro_url_ok(link_url)),
  media_paths text[] not null default '{}' check (cardinality(media_paths) <= 4),
  status text not null default 'active' check (status in ('active','removed')),
  like_count int not null default 0, comment_count int not null default 0, share_count int not null default 0,
  save_count int not null default 0, view_count int not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (char_length(body) > 0 or cardinality(media_paths) > 0));
create index if not exists feed_posts_time_idx on public.feed_posts (created_at desc, id) where status = 'active';
create index if not exists feed_posts_pro_idx on public.feed_posts (pro_id, created_at desc);
create index if not exists feed_posts_tags_idx on public.feed_posts using gin (hashtags);

create table if not exists public.feed_likes (post_id uuid not null references public.feed_posts(id) on delete cascade, user_id uuid not null references public.profiles(id) on delete cascade, created_at timestamptz not null default now(), primary key (post_id, user_id));
create table if not exists public.feed_saves (post_id uuid not null references public.feed_posts(id) on delete cascade, user_id uuid not null references public.profiles(id) on delete cascade, created_at timestamptz not null default now(), primary key (post_id, user_id));
create table if not exists public.feed_shares (post_id uuid not null references public.feed_posts(id) on delete cascade, user_id uuid not null references public.profiles(id) on delete cascade, created_at timestamptz not null default now(), primary key (post_id, user_id));
create table if not exists public.feed_views (post_id uuid not null references public.feed_posts(id) on delete cascade, user_id uuid not null references public.profiles(id) on delete cascade, day date not null default current_date, primary key (post_id, user_id, day));
create table if not exists public.feed_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.feed_posts(id) on delete cascade,
  parent_id uuid references public.feed_comments(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  pro_id uuid references public.pro_profiles(id) on delete set null,
  body text not null check (char_length(body) between 1 and 1000),
  status text not null default 'active' check (status in ('active','removed')),
  created_at timestamptz not null default now(), edited_at timestamptz);
create index if not exists feed_comments_post_idx on public.feed_comments (post_id, created_at);
create table if not exists public.pro_follows (pro_id uuid not null references public.pro_profiles(id) on delete cascade, follower_id uuid not null references public.profiles(id) on delete cascade, created_at timestamptz not null default now(), primary key (pro_id, follower_id));
create index if not exists pro_follows_follower_idx on public.pro_follows (follower_id);
create table if not exists public.pro_counts (pro_id uuid primary key references public.pro_profiles(id) on delete cascade, followers int not null default 0, posts int not null default 0);

alter table public.feed_posts enable row level security; alter table public.feed_likes enable row level security; alter table public.feed_saves enable row level security;
alter table public.feed_shares enable row level security; alter table public.feed_views enable row level security; alter table public.feed_comments enable row level security;
alter table public.pro_follows enable row level security; alter table public.pro_counts enable row level security;
revoke all on public.feed_posts, public.feed_likes, public.feed_saves, public.feed_shares, public.feed_views, public.feed_comments, public.pro_follows, public.pro_counts from anon, authenticated;
grant all on public.feed_posts, public.feed_likes, public.feed_saves, public.feed_shares, public.feed_views, public.feed_comments, public.pro_follows, public.pro_counts to service_role;

-- Counters are recounted by the database, so they can never drift or double count.
create or replace function public.feed_recount() returns trigger language plpgsql security definer set search_path = public as $$
declare pid uuid := coalesce(new.post_id, old.post_id);
begin
  update feed_posts set like_count = (select count(*) from feed_likes where post_id = pid), save_count = (select count(*) from feed_saves where post_id = pid),
    share_count = (select count(*) from feed_shares where post_id = pid), comment_count = (select count(*) from feed_comments where post_id = pid and status = 'active') where id = pid;
  return null;
end $$;
drop trigger if exists feed_likes_rc on public.feed_likes; create trigger feed_likes_rc after insert or delete on public.feed_likes for each row execute function public.feed_recount();
drop trigger if exists feed_saves_rc on public.feed_saves; create trigger feed_saves_rc after insert or delete on public.feed_saves for each row execute function public.feed_recount();
drop trigger if exists feed_shares_rc on public.feed_shares; create trigger feed_shares_rc after insert or delete on public.feed_shares for each row execute function public.feed_recount();
drop trigger if exists feed_comments_rc on public.feed_comments; create trigger feed_comments_rc after insert or update of status or delete on public.feed_comments for each row execute function public.feed_recount();

create or replace function public.pro_recount() returns trigger language plpgsql security definer set search_path = public as $$
declare pid uuid := coalesce(new.pro_id, old.pro_id);
begin
  if exists (select 1 from pro_profiles where id = pid) then
    insert into pro_counts (pro_id, followers, posts) values (pid, (select count(*) from pro_follows where pro_id = pid), (select count(*) from feed_posts where pro_id = pid and status = 'active'))
    on conflict (pro_id) do update set followers = excluded.followers, posts = excluded.posts;
  end if;
  return null;
end $$;
drop trigger if exists pro_follows_rc on public.pro_follows; create trigger pro_follows_rc after insert or delete on public.pro_follows for each row execute function public.pro_recount();
drop trigger if exists feed_posts_rc on public.feed_posts; create trigger feed_posts_rc after insert or update of status or delete on public.feed_posts for each row execute function public.pro_recount();

-- Safe public views (no owner ids). Posts of suspended or revoked professionals disappear because pro_public only lists approved ones.
create or replace view public.pro_page as
select p.id, p.handle, p.display_name, p.category, p.bio, p.location, p.website, p.portfolio_url, p.contact_info, p.services, p.avatar_url, p.cover_url, p.badge_active, p.created_at,
  coalesce(c.followers, 0) as followers, coalesce(c.posts, 0) as posts,
  exists (select 1 from public.pro_follows f where f.pro_id = p.id and f.follower_id = auth.uid()) as following
from public.pro_public p left join public.pro_counts c on c.pro_id = p.id;
create or replace view public.feed_view as
select f.id, f.pro_id, f.kind, f.body, f.hashtags, f.link_url, f.media_paths, f.like_count, f.comment_count, f.share_count, f.save_count, f.view_count, f.created_at,
  p.handle, p.display_name, p.category, p.avatar_url, p.badge_active,
  exists (select 1 from public.feed_likes l where l.post_id = f.id and l.user_id = auth.uid()) as liked,
  exists (select 1 from public.feed_saves s where s.post_id = f.id and s.user_id = auth.uid()) as saved,
  exists (select 1 from public.pro_follows x where x.pro_id = f.pro_id and x.follower_id = auth.uid()) as following,
  (f.author_id = auth.uid()) as mine
from public.feed_posts f join public.pro_public p on p.id = f.pro_id
where f.status = 'active';
revoke all on public.pro_page, public.feed_view from anon, authenticated;
grant select on public.pro_page, public.feed_view to authenticated;

-- Feed pictures: public to read once posted; only an active, approved professional can upload, into their own folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('feed-media', 'feed-media', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists feedmedia_insert on storage.objects;
create policy feedmedia_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'feed-media' and (storage.foldername(name))[1] = auth.uid()::text and public.pro_can_publish(auth.uid()));

create or replace function public.feed_publish(p_kind text, p_body text, p_link text, p_media text[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pid uuid; tags text[]; m text; new_id uuid;
begin
  if me is null or not public.pro_can_publish(me) then raise exception 'Your professional plan must be active to publish.'; end if;
  if p_kind not in ('text','image','product','service','announcement','portfolio','update') then raise exception 'Invalid post type.'; end if;
  if char_length(trim(coalesce(p_body, ''))) = 0 and coalesce(cardinality(p_media), 0) = 0 then raise exception 'Write something or add a picture.'; end if;
  if char_length(coalesce(p_body, '')) > 2000 then raise exception 'Posts can be up to 2000 characters.'; end if;
  if not public.pro_url_ok(p_link) then raise exception 'Links must start with https://'; end if;
  if coalesce(cardinality(p_media), 0) > 4 then raise exception 'Up to 4 pictures.'; end if;
  foreach m in array coalesce(p_media, '{}'::text[]) loop
    if m not like me::text || '/%' then raise exception 'Invalid picture.'; end if;
  end loop;
  if (select count(*) from feed_posts where author_id = me and created_at > now() - interval '1 day') >= 20 then raise exception 'Daily post limit reached.'; end if;
  select id into pid from pro_profiles where owner_id = me;
  select coalesce(array_agg(distinct x), '{}'::text[]) into tags from (select lower((regexp_matches(coalesce(p_body, ''), '#([A-Za-z0-9_]{2,30})', 'g'))[1]) as x) s;
  tags := tags[1:10];
  insert into feed_posts (pro_id, author_id, kind, body, hashtags, link_url, media_paths)
    values (pid, me, p_kind, trim(coalesce(p_body, '')), tags, nullif(p_link, ''), coalesce(p_media, '{}'::text[])) returning id into new_id;
  return new_id;
end $$;

create or replace function public.feed_delete(p_post uuid) returns void
language plpgsql security definer set search_path = public as $$
declare f feed_posts%rowtype;
begin
  select * into f from feed_posts where id = p_post;
  if not found then raise exception 'Post not found.'; end if;
  if f.author_id <> auth.uid() and not public.has_perm('feed.moderate') then raise exception 'Not allowed.'; end if;
  update feed_posts set status = 'removed', updated_at = now() where id = p_post;
  if f.author_id <> auth.uid() then perform public.log_admin(f.author_id, 'feed_remove', 'Post removed by moderator', jsonb_build_object('post', p_post)); end if;
end $$;

create or replace function public.feed_toggle(p_kind text, p_post uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not public.is_active_user() then raise exception 'Not allowed.'; end if;
  if not exists (select 1 from feed_posts where id = p_post and status = 'active') then raise exception 'Post not found.'; end if;
  if p_kind = 'like' then
    if p_on then insert into feed_likes (post_id, user_id) values (p_post, me) on conflict do nothing; else delete from feed_likes where post_id = p_post and user_id = me; end if;
  elsif p_kind = 'save' then
    if p_on then insert into feed_saves (post_id, user_id) values (p_post, me) on conflict do nothing; else delete from feed_saves where post_id = p_post and user_id = me; end if;
  else raise exception 'Invalid action.'; end if;
end $$;

create or replace function public.feed_share(p_post uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists (select 1 from feed_posts where id = p_post and status = 'active') then raise exception 'Post not found.'; end if;
  insert into feed_shares (post_id, user_id) values (p_post, auth.uid()) on conflict do nothing;   -- one share per person per post
end $$;

create or replace function public.feed_view_ping(p_post uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then return; end if;
  insert into feed_views (post_id, user_id) values (p_post, auth.uid()) on conflict do nothing;
  get diagnostics n = row_count;
  if n > 0 then update feed_posts set view_count = view_count + 1 where id = p_post and status = 'active'; end if;   -- one view per person per post per day
end $$;

create or replace function public.feed_follow(p_pro uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not public.is_active_user() then raise exception 'Not allowed.'; end if;
  if not exists (select 1 from pro_profiles where id = p_pro and verification_status = 'approved') then raise exception 'Professional not found.'; end if;
  if exists (select 1 from pro_profiles where id = p_pro and owner_id = me) then raise exception 'You can’t follow yourself.'; end if;
  if p_on then insert into pro_follows (pro_id, follower_id) values (p_pro, me) on conflict do nothing; else delete from pro_follows where pro_id = p_pro and follower_id = me; end if;
end $$;

create or replace function public.feed_comment(p_post uuid, p_parent uuid, p_body text, p_as_pro boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pid uuid; cid uuid;
begin
  if me is null or not public.is_active_user() then raise exception 'Not allowed.'; end if;
  if not exists (select 1 from feed_posts where id = p_post and status = 'active') then raise exception 'Post not found.'; end if;
  if char_length(trim(coalesce(p_body, ''))) < 1 or char_length(p_body) > 1000 then raise exception 'Comments are 1 to 1000 characters.'; end if;
  if p_parent is not null and not exists (select 1 from feed_comments where id = p_parent and post_id = p_post and parent_id is null and status = 'active') then raise exception 'You can reply to a comment on this post.'; end if;
  if (select count(*) from feed_comments where user_id = me and created_at > now() - interval '1 day') >= 60 then raise exception 'Daily comment limit reached.'; end if;
  if p_as_pro then
    select id into pid from pro_profiles where owner_id = me and verification_status = 'approved';
    if pid is null then raise exception 'Professional identity not available.'; end if;
  end if;
  insert into feed_comments (post_id, parent_id, user_id, pro_id, body) values (p_post, p_parent, me, pid, trim(p_body)) returning id into cid;
  insert into notifications (user_id, type, payload) select f.author_id, 'feed', jsonb_build_object('event', 'comment', 'post', p_post) from feed_posts f where f.id = p_post and f.author_id <> me;
  return cid;
end $$;

create or replace function public.feed_comment_edit(p_id uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if char_length(trim(coalesce(p_body, ''))) < 1 or char_length(p_body) > 1000 then raise exception 'Comments are 1 to 1000 characters.'; end if;
  update feed_comments set body = trim(p_body), edited_at = now() where id = p_id and user_id = auth.uid() and status = 'active' and public.is_active_user();
  if not found then raise exception 'Not allowed.'; end if;
end $$;

create or replace function public.feed_comment_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c feed_comments%rowtype;
begin
  select * into c from feed_comments where id = p_id;
  if not found then raise exception 'Comment not found.'; end if;
  if c.user_id <> auth.uid() and not public.has_perm('feed.moderate') then raise exception 'Not allowed.'; end if;
  update feed_comments set status = 'removed' where id = p_id;
  if c.user_id <> auth.uid() then perform public.log_admin(c.user_id, 'feed_comment_remove', 'Comment removed by moderator', jsonb_build_object('comment', p_id)); end if;
end $$;

create or replace function public.feed_comments_list(p_post uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x.j order by x.c), '[]'::jsonb) from (
    select c.created_at c, jsonb_build_object('id', c.id, 'parent_id', c.parent_id, 'body', c.body, 'created_at', c.created_at, 'edited_at', c.edited_at, 'mine', c.user_id = auth.uid(),
      'name', coalesce(pp.display_name, u.full_name), 'handle', coalesce(pp.handle::text, u.username::text), 'avatar_url', coalesce(pp.avatar_url, u.avatar_url),
      'is_pro', pp.id is not null, 'badge_active', coalesce(pp.badge_active, false), 'badge', u.badge, 'verified_until', u.verified_until, 'pro_until', u.pro_until,
      'user_id', case when c.pro_id is null then c.user_id else null end) j
    from feed_comments c join profiles u on u.id = c.user_id left join pro_public pp on pp.id = c.pro_id
    where c.post_id = p_post and c.status = 'active' and exists (select 1 from feed_posts f where f.id = p_post and f.status = 'active')
    order by c.created_at desc limit 80) x
$$;

revoke all on function public.feed_publish(text,text,text,text[]), public.feed_delete(uuid), public.feed_toggle(text,uuid,boolean), public.feed_share(uuid), public.feed_view_ping(uuid),
  public.feed_follow(uuid,boolean), public.feed_comment(uuid,uuid,text,boolean), public.feed_comment_edit(uuid,text), public.feed_comment_delete(uuid), public.feed_comments_list(uuid) from public, anon;
grant execute on function public.feed_publish(text,text,text,text[]), public.feed_delete(uuid), public.feed_toggle(text,uuid,boolean), public.feed_share(uuid), public.feed_view_ping(uuid),
  public.feed_follow(uuid,boolean), public.feed_comment(uuid,uuid,text,boolean), public.feed_comment_edit(uuid,text), public.feed_comment_delete(uuid), public.feed_comments_list(uuid) to authenticated;

select to_regclass('public.feed_view') as feed_view, (select count(*) from storage.buckets where id = 'feed-media') as feed_bucket_should_be_1;
