-- PHASE 3, PART A: permission model + Shigo Professional identity, applications and private documents.
-- Additive only: no existing table is dropped or rewritten, no existing row is changed. Safe to run more than once.
-- Needs the earlier migrations (founder, moderation_log, notifications). The Paystack and Shigo Verified tables are not touched.

-- ===== 0021: permissions (today only the founder holds them; moderators can be added later without code changes) =====
create table if not exists public.admin_permissions (key text primary key, description text not null);
create table if not exists public.admin_roles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  permission text not null references public.admin_permissions(key) on delete cascade,
  granted_by uuid references public.profiles(id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (user_id, permission));
alter table public.admin_permissions enable row level security;
alter table public.admin_roles enable row level security;
revoke all on public.admin_permissions, public.admin_roles from anon, authenticated;
grant all on public.admin_permissions, public.admin_roles to service_role;
insert into public.admin_permissions (key, description) values
  ('pro.review', 'Review professional applications and documents'),
  ('pro.suspend', 'Suspend, revoke or restore professional accounts'),
  ('feed.moderate', 'Moderate Shigo Feed posts and comments'),
  ('status.moderate', 'Moderate Shigo Status updates'),
  ('reports.review', 'Review user reports'),
  ('payments.view', 'View subscription and payment records')
on conflict (key) do nothing;

-- The founder always passes. Any other account passes only with an explicit grant AND an active account.
create or replace function public.has_perm(p_perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or (public.is_active_user() and exists (select 1 from admin_roles r where r.user_id = auth.uid() and r.permission = p_perm))
$$;
revoke all on function public.has_perm(text) from public, anon;
grant execute on function public.has_perm(text) to authenticated;

-- Audit trail: keeps the previous and new state of every significant admin action.
alter table public.moderation_log add column if not exists details jsonb;
create or replace function public.log_admin(p_target uuid, p_action text, p_reason text, p_details jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into moderation_log (admin_id, target_id, action, reason, details) values (auth.uid(), p_target, p_action, left(p_reason, 500), p_details);
end $$;
revoke all on function public.log_admin(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.log_admin(uuid, text, text, jsonb) to service_role;

-- ===== 0022: professional identity =====
create or replace function public.pro_url_ok(u text) returns boolean language sql immutable as
$$ select u is null or u = '' or u ~* '^https://[^[:space:]]{3,300}$' $$;

create table if not exists public.pro_profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references public.profiles(id) on delete cascade,
  handle citext not null unique check (handle ~ '^[a-z0-9_]{3,30}$'),
  display_name text not null check (char_length(display_name) between 2 and 80),
  category text not null check (char_length(category) between 2 and 60),
  bio text not null default '' check (char_length(bio) <= 500),
  location text not null default '' check (char_length(location) <= 80),
  website text check (public.pro_url_ok(website)),
  portfolio_url text check (public.pro_url_ok(portfolio_url)),
  contact_info text not null default '' check (char_length(contact_info) <= 200),
  services text[] not null default '{}' check (cardinality(services) <= 20),
  avatar_url text,
  cover_url text,
  verification_status text not null default 'pending' check (verification_status in ('draft','pending','more_info','approved','rejected','suspended','revoked')),
  publishing_disabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
create index if not exists pro_profiles_status_idx on public.pro_profiles (verification_status);

create table if not exists public.pro_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  pro_id uuid not null references public.pro_profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','more_info','approved','rejected')),
  evidence_note text not null default '' check (char_length(evidence_note) <= 2000),
  reviewer_note text check (char_length(reviewer_note) <= 1000),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
create unique index if not exists pro_app_one_open on public.pro_applications (user_id) where status in ('pending','more_info');

create table if not exists public.pro_documents (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.pro_applications(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  path text not null unique,
  kind text not null check (kind in ('identity','business_registration','portfolio','other')),
  mime text not null,
  size_bytes int not null check (size_bytes between 1 and 10485760),
  created_at timestamptz not null default now());

alter table public.pro_profiles enable row level security;
alter table public.pro_applications enable row level security;
alter table public.pro_documents enable row level security;
-- pro_profiles has NO direct client access. People read it through the safe view and functions in Part B, so owner ids stay hidden.
revoke all on public.pro_profiles from anon, authenticated;
revoke all on public.pro_applications, public.pro_documents from anon, authenticated;
grant all on public.pro_profiles, public.pro_applications, public.pro_documents to service_role;
grant select on public.pro_applications, public.pro_documents to authenticated;
drop policy if exists proapp_read on public.pro_applications;
create policy proapp_read on public.pro_applications for select to authenticated using (user_id = auth.uid() or public.has_perm('pro.review'));
drop policy if exists prodoc_read on public.pro_documents;
-- Only the file's details are readable (by its owner and reviewers). The FILE itself is never readable from the browser.
create policy prodoc_read on public.pro_documents for select to authenticated using (user_id = auth.uid() or public.has_perm('pro.review'));

-- Private bucket for verification documents. Applicants can upload into their own folder only; nobody can read, list or overwrite from the app.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pro-docs', 'pro-docs', false, 10485760, array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists prodocs_insert on storage.objects;
create policy prodocs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'pro-docs' and (storage.foldername(name))[1] = auth.uid()::text and public.is_active_user());

-- Apply (or re-apply after "more information needed" / a rejection).
create or replace function public.pro_apply(p_handle text, p_name text, p_category text, p_bio text, p_location text, p_website text, p_portfolio text,
  p_contact text, p_services text[], p_evidence text, p_avatar text, p_cover text) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pid uuid; st text; aid uuid; h text := lower(trim(coalesce(p_handle, '')));
        pre text := 'https://mznjcnclnexfvdsmzrnj.supabase.co/storage/v1/object/public/avatars/';
begin
  if me is null or not public.is_active_user() then raise exception 'Not allowed.'; end if;
  if h !~ '^[a-z0-9_]{3,30}$' then raise exception 'Handle: 3 to 30 letters, numbers or underscores.'; end if;
  if h in ('admin','administrator','support','shigo','shigoconnect','staff','moderator','founder','official','security','help','professional') then raise exception 'That handle is reserved.'; end if;
  if char_length(trim(coalesce(p_name, ''))) < 2 or char_length(trim(p_name)) > 80 then raise exception 'Enter your professional or business name.'; end if;
  if char_length(trim(coalesce(p_category, ''))) < 2 then raise exception 'Choose a category.'; end if;
  if char_length(trim(coalesce(p_evidence, ''))) < 10 then raise exception 'Tell us how we can verify you (website, portfolio, social pages or documents).'; end if;
  if not public.pro_url_ok(p_website) or not public.pro_url_ok(p_portfolio) then raise exception 'Links must start with https://'; end if;
  if (p_avatar is not null and p_avatar <> '' and p_avatar not like pre || me::text || '/%') or (p_cover is not null and p_cover <> '' and p_cover not like pre || me::text || '/%') then raise exception 'Invalid picture.'; end if;
  if (select count(*) from pro_applications where user_id = me and submitted_at > now() - interval '1 day') >= 3 then raise exception 'Too many applications today. Please try tomorrow.'; end if;
  if exists (select 1 from pro_profiles where handle = h and owner_id <> me) then raise exception 'That handle is taken.'; end if;
  select id, verification_status into pid, st from pro_profiles where owner_id = me;
  if st in ('suspended', 'revoked') then raise exception 'Your professional account is restricted. Please contact support.'; end if;
  if st = 'approved' then raise exception 'Your professional account is already approved.'; end if;
  if st = 'pending' then raise exception 'Your application is already under review.'; end if;
  if pid is null then
    insert into pro_profiles (owner_id, handle, display_name, category, bio, location, website, portfolio_url, contact_info, services, avatar_url, cover_url, verification_status)
    values (me, h, trim(p_name), trim(p_category), left(coalesce(p_bio, ''), 500), left(coalesce(p_location, ''), 80), nullif(p_website, ''), nullif(p_portfolio, ''),
            left(coalesce(p_contact, ''), 200), coalesce(p_services, '{}'), nullif(p_avatar, ''), nullif(p_cover, ''), 'pending') returning id into pid;
  else
    update pro_profiles set handle = h, display_name = trim(p_name), category = trim(p_category), bio = left(coalesce(p_bio, ''), 500), location = left(coalesce(p_location, ''), 80),
      website = nullif(p_website, ''), portfolio_url = nullif(p_portfolio, ''), contact_info = left(coalesce(p_contact, ''), 200), services = coalesce(p_services, '{}'),
      avatar_url = coalesce(nullif(p_avatar, ''), avatar_url), cover_url = coalesce(nullif(p_cover, ''), cover_url), verification_status = 'pending', updated_at = now() where id = pid;
  end if;
  select id into aid from pro_applications where user_id = me and status = 'more_info';
  if aid is not null then
    update pro_applications set status = 'pending', evidence_note = left(trim(p_evidence), 2000), updated_at = now() where id = aid;
  else
    insert into pro_applications (user_id, pro_id, evidence_note) values (me, pid, left(trim(p_evidence), 2000)) returning id into aid;
  end if;
  insert into notifications (user_id, type, payload) select public.founder_id(), 'professional', jsonb_build_object('event', 'application_submitted') where public.founder_id() is not null;
  return aid;
end $$;

-- Record an uploaded document against an open application. The file must already sit in the applicant's own private folder.
create or replace function public.pro_add_document(p_app uuid, p_path text, p_kind text, p_mime text, p_size int) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Not allowed.'; end if;
  if not exists (select 1 from pro_applications where id = p_app and user_id = me and status in ('pending', 'more_info')) then raise exception 'No open application.'; end if;
  if p_path not like me::text || '/%' then raise exception 'Invalid file location.'; end if;
  if (select count(*) from pro_documents where application_id = p_app) >= 6 then raise exception 'You can attach up to 6 documents.'; end if;
  insert into pro_documents (application_id, user_id, path, kind, mime, size_bytes) values (p_app, me, p_path, p_kind, p_mime, p_size) on conflict (path) do nothing;
end $$;

-- Owner edits. A suspended or revoked account cannot edit. Name and category are locked once approved (stops impersonation after review).
create or replace function public.pro_update_profile(p_name text, p_category text, p_bio text, p_location text, p_website text, p_portfolio text,
  p_contact text, p_services text[], p_avatar text, p_cover text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); st text; pre text := 'https://mznjcnclnexfvdsmzrnj.supabase.co/storage/v1/object/public/avatars/';
begin
  select verification_status into st from pro_profiles where owner_id = me;
  if st is null then raise exception 'No professional profile.'; end if;
  if st in ('suspended', 'revoked') then raise exception 'Your professional account is restricted.'; end if;
  if not public.pro_url_ok(p_website) or not public.pro_url_ok(p_portfolio) then raise exception 'Links must start with https://'; end if;
  if (p_avatar is not null and p_avatar <> '' and p_avatar not like pre || me::text || '/%') or (p_cover is not null and p_cover <> '' and p_cover not like pre || me::text || '/%') then raise exception 'Invalid picture.'; end if;
  update pro_profiles set
    display_name = case when st = 'approved' then display_name else coalesce(nullif(trim(p_name), ''), display_name) end,
    category = case when st = 'approved' then category else coalesce(nullif(trim(p_category), ''), category) end,
    bio = left(coalesce(p_bio, bio), 500), location = left(coalesce(p_location, location), 80), website = nullif(p_website, ''), portfolio_url = nullif(p_portfolio, ''),
    contact_info = left(coalesce(p_contact, contact_info), 200), services = coalesce(p_services, services),
    avatar_url = coalesce(nullif(p_avatar, ''), avatar_url), cover_url = coalesce(nullif(p_cover, ''), cover_url), updated_at = now()
  where owner_id = me;
end $$;

-- Admin: decide an application. Every decision needs a message to the applicant (except approval) and is written to the audit log with before/after state.
create or replace function public.admin_pro_decide(p_app uuid, p_decision text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare a pro_applications%rowtype; newst text; prev text;
begin
  if not public.has_perm('pro.review') then raise exception 'Not allowed.'; end if;
  if p_decision not in ('approve', 'reject', 'more_info') then raise exception 'Invalid decision.'; end if;
  if p_decision <> 'approve' and char_length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Please explain your decision to the applicant.'; end if;
  select * into a from pro_applications where id = p_app for update;
  if not found or a.status not in ('pending', 'more_info') then raise exception 'This application is not open.'; end if;
  select verification_status into prev from pro_profiles where id = a.pro_id;
  newst := case p_decision when 'approve' then 'approved' when 'reject' then 'rejected' else 'more_info' end;
  update pro_applications set status = newst, reviewer_note = nullif(trim(p_note), ''), reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now() where id = p_app;
  update pro_profiles set verification_status = newst, updated_at = now() where id = a.pro_id;
  perform public.log_admin(a.user_id, 'pro_' || p_decision, p_note, jsonb_build_object('from', prev, 'to', newst, 'application', p_app));
  insert into notifications (user_id, type, payload) values (a.user_id, 'professional', jsonb_build_object('event', newst, 'note', left(coalesce(p_note, ''), 300)));
end $$;

-- Admin: suspend / reinstate / revoke / restore a professional account, or switch its publishing off. A reason is always required.
create or replace function public.admin_pro_set_status(p_pro uuid, p_action text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r pro_profiles%rowtype; newst text; pub boolean;
begin
  if not public.has_perm('pro.suspend') then raise exception 'Not allowed.'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'A reason is required.'; end if;
  select * into r from pro_profiles where id = p_pro for update;
  if not found then raise exception 'Professional profile not found.'; end if;
  newst := r.verification_status; pub := r.publishing_disabled;
  if p_action = 'suspend' and r.verification_status = 'approved' then newst := 'suspended';
  elsif p_action = 'reinstate' and r.verification_status = 'suspended' then newst := 'approved';
  elsif p_action = 'revoke' and r.verification_status in ('approved', 'suspended') then newst := 'revoked';
  elsif p_action = 'restore' and r.verification_status = 'revoked' then newst := 'approved';
  elsif p_action = 'disable_publishing' then pub := true;
  elsif p_action = 'enable_publishing' then pub := false;
  else raise exception 'That action does not apply to the current status.'; end if;
  update pro_profiles set verification_status = newst, publishing_disabled = pub, updated_at = now() where id = p_pro;
  perform public.log_admin(r.owner_id, 'pro_' || p_action, p_reason, jsonb_build_object('from', r.verification_status, 'to', newst, 'publishing_was_disabled', r.publishing_disabled, 'publishing_now_disabled', pub));
  insert into notifications (user_id, type, payload) values (r.owner_id, 'professional', jsonb_build_object('event', p_action, 'note', left(p_reason, 300)));
end $$;

-- Admin list (includes the owner, which the public view hides).
create or replace function public.admin_pro_list(p_status text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('pro.review') then raise exception 'Not allowed.'; end if;
  return coalesce((select jsonb_agg(x.j order by x.c desc) from (
    select p.created_at c, jsonb_build_object('id', p.id, 'owner_id', p.owner_id, 'owner_name', o.full_name, 'owner_username', o.username, 'handle', p.handle, 'display_name', p.display_name,
      'category', p.category, 'status', p.verification_status, 'publishing_disabled', p.publishing_disabled,
      'application_id', (select a.id from pro_applications a where a.pro_id = p.id order by a.submitted_at desc limit 1),
      'documents', (select count(*) from pro_documents d where d.user_id = p.owner_id)) j
    from pro_profiles p join profiles o on o.id = p.owner_id
    where p_status is null or p.verification_status = p_status limit 200) x), '[]'::jsonb);
end $$;

revoke all on function public.pro_apply(text,text,text,text,text,text,text,text,text[],text,text,text), public.pro_add_document(uuid,text,text,text,int),
  public.pro_update_profile(text,text,text,text,text,text,text,text[],text,text), public.admin_pro_decide(uuid,text,text),
  public.admin_pro_set_status(uuid,text,text), public.admin_pro_list(text) from public, anon;
grant execute on function public.pro_apply(text,text,text,text,text,text,text,text,text[],text,text,text), public.pro_add_document(uuid,text,text,text,int),
  public.pro_update_profile(text,text,text,text,text,text,text,text[],text,text), public.admin_pro_decide(uuid,text,text),
  public.admin_pro_set_status(uuid,text,text), public.admin_pro_list(text) to authenticated;

select (select count(*) from public.admin_permissions) as permissions_should_be_6,
       to_regclass('public.pro_profiles') as pro_profiles_table,
       (select count(*) from storage.buckets where id = 'pro-docs' and public = false) as private_docs_bucket_should_be_1;
