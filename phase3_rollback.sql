-- ROLLBACK for Phase 3. Removes ONLY what Phase 3 added. Run it only if you want to undo Phase 3.
-- It deletes any professional applications, documents records and Professional billing rows created since (none exist before the screens are built).
-- It never touches profiles data, Shigo Verified (sv_*), payments, messages, groups or any existing table.
drop function if exists public.set_mode(text), public.my_mode(), public.my_pro(), public.is_friend(uuid, uuid), public.my_friends(),
  public.pro_can_publish(uuid), public.pro_apply_payment(uuid,text,text,bigint,int,text,text,text,int,text),
  public.admin_pro_list(text), public.admin_pro_set_status(uuid,text,text), public.admin_pro_decide(uuid,text,text),
  public.pro_update_profile(text,text,text,text,text,text,text,text[],text,text), public.pro_add_document(uuid,text,text,text,int),
  public.pro_apply(text,text,text,text,text,text,text,text,text[],text,text,text), public.log_admin(uuid,text,text,jsonb), public.has_perm(text), public.pro_url_ok(text);
drop view if exists public.pro_public;
drop table if exists public.pro_documents, public.pro_applications, public.pro_profiles, public.pro_payments, public.pro_subscriptions, public.pro_plans, public.admin_roles, public.admin_permissions cascade;
alter table public.profiles drop column if exists pro_until;
alter table public.user_settings drop constraint if exists user_settings_active_mode_check;
alter table public.user_settings drop column if exists active_mode;
alter table public.moderation_log drop column if exists details;
drop index if exists public.contacts_reverse_idx;
drop policy if exists prodocs_insert on storage.objects;
-- The private pro-docs bucket is left in place so no uploaded file is ever lost. Delete it by hand in Storage if you want it gone.
do $$ begin perform cron.unschedule('shigo-expire-pro'); exception when others then null; end $$;
