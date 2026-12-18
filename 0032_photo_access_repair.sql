-- 0032: photo access repair. Safe to run more than once. Replaces the photo part of 0031 and also fixes permissions on the helper functions.
create or replace function public.safe_uuid(t text) returns uuid
language plpgsql immutable as $$
begin
  return t::uuid;
exception when others then
  return null;
end $$;

-- The photo rules call these helpers; make sure the signed-in role is allowed to run them.
grant execute on function public.safe_uuid(text) to anon, authenticated, service_role;
grant execute on function public.is_conversation_member(uuid) to authenticated, service_role;
grant execute on function public.can_message(uuid) to authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

drop policy if exists media_insert on storage.objects;
drop policy if exists media_read on storage.objects;
drop policy if exists media_delete on storage.objects;
create policy media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-media' and public.can_message(public.safe_uuid((storage.foldername(name))[1])));
create policy media_read on storage.objects for select to authenticated
  using (bucket_id = 'chat-media' and public.is_conversation_member(public.safe_uuid((storage.foldername(name))[1])));
create policy media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'chat-media' and owner_id = auth.uid()::text);

-- Evidence. Every value should be true or the number shown.
select has_function_privilege('authenticated', 'public.safe_uuid(text)', 'execute') as safe_uuid_ok,
       has_function_privilege('authenticated', 'public.is_conversation_member(uuid)', 'execute') as member_check_ok,
       has_function_privilege('authenticated', 'public.can_message(uuid)', 'execute') as can_message_ok,
       (select count(*) from pg_policies where schemaname = 'storage' and policyname in ('media_insert','media_read','media_delete')) as media_policies_should_be_3,
       (select count(*) from storage.buckets where id = 'chat-media') as chat_media_bucket_should_be_1,
       (select count(*) from storage.objects where bucket_id = 'chat-media') as photo_files_in_storage;
