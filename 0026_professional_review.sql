-- PHASE 4: Professional application review. Additive; safe to run more than once. Needs Phase 3 first.

-- A richer admin list (adds the profile details the reviewer needs). Owner details are visible to reviewers only.
create or replace function public.admin_pro_list(p_status text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('pro.review') then raise exception 'Not allowed.'; end if;
  return coalesce((select jsonb_agg(x.j order by x.c desc) from (
    select p.created_at c, jsonb_build_object('id', p.id, 'owner_id', p.owner_id, 'owner_name', o.full_name, 'owner_username', o.username,
      'handle', p.handle, 'display_name', p.display_name, 'category', p.category, 'bio', p.bio, 'location', p.location, 'website', p.website,
      'portfolio_url', p.portfolio_url, 'contact_info', p.contact_info, 'services', p.services, 'avatar_url', p.avatar_url, 'cover_url', p.cover_url,
      'status', p.verification_status, 'publishing_disabled', p.publishing_disabled,
      'application_id', (select a.id from pro_applications a where a.pro_id = p.id order by a.submitted_at desc limit 1),
      'documents', (select count(*) from pro_documents d where d.user_id = p.owner_id)) j
    from pro_profiles p join profiles o on o.id = p.owner_id
    where p_status is null or p.verification_status = p_status limit 200) x), '[]'::jsonb);
end $$;
revoke all on function public.admin_pro_list(text) from public, anon;
grant execute on function public.admin_pro_list(text) to authenticated;

-- Document retention (approved plan): rejected applications 30 days after the decision, approved ones 12 months after approval,
-- and immediately queued when an account (and so its application) is deleted. A daily job removes the files.
create table if not exists public.pro_doc_trash (path text primary key, created_at timestamptz not null default now());
alter table public.pro_doc_trash enable row level security;
revoke all on public.pro_doc_trash from anon, authenticated;
grant all on public.pro_doc_trash to service_role;
create or replace function public.trash_pro_doc() returns trigger
language plpgsql security definer set search_path = public as $$
begin insert into pro_doc_trash (path) values (old.path) on conflict do nothing; return old; end $$;
drop trigger if exists trash_pro_doc_trg on public.pro_documents;
create trigger trash_pro_doc_trg before delete on public.pro_documents for each row execute function public.trash_pro_doc();

create or replace function public.pro_docs_due() returns table (id uuid)
language sql stable security definer set search_path = public as $$
  select d.id from pro_documents d join pro_applications a on a.id = d.application_id
  where (a.status = 'rejected' and a.reviewed_at < now() - interval '30 days')
     or (a.status = 'approved' and a.reviewed_at < now() - interval '365 days')
$$;
revoke all on function public.pro_docs_due() from public, anon, authenticated;
grant execute on function public.pro_docs_due() to service_role;

do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('shigo-purge-pro-docs', '41 3 * * *',
    $c$ select net.http_post(url := 'https://mznjcnclnexfvdsmzrnj.supabase.co/functions/v1/pro-docs',
          headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', (select secret from public.push_config where id = 1)),
          body := '{"action":"purge"}'::jsonb); $c$);
exception when others then raise notice 'pg_cron could not be enabled: %', sqlerrm;
end $$;
select to_regclass('public.pro_doc_trash') as trash_table, (select count(*) from public.pro_docs_due()) as documents_due_now;
