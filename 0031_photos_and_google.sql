-- 0031: safer photo access rules + Google sign-in support. Additive; safe to run more than once.

-- 1) Photo (chat-media) access rules, same logic as before but they can no longer fail on an odd folder name.
create or replace function public.safe_uuid(t text) returns uuid
language plpgsql immutable as $$
begin
  return t::uuid;
exception when others then
  return null;
end $$;

drop policy if exists media_insert on storage.objects;
drop policy if exists media_read on storage.objects;
drop policy if exists media_delete on storage.objects;
create policy media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-media' and public.can_message(public.safe_uuid((storage.foldername(name))[1])));
create policy media_read on storage.objects for select to authenticated
  using (bucket_id = 'chat-media' and public.is_conversation_member(public.safe_uuid((storage.foldername(name))[1])));
create policy media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'chat-media' and owner_id = auth.uid()::text);

-- 2) New accounts. Typed sign-ups behave exactly as before (the username must be valid and free).
--    Sign-ups without a typed username (Google) get a free, valid username made from the email name.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare uname text; fname text; base text; n int := 0;
begin
  fname := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), nullif(trim(new.raw_user_meta_data->>'name'), ''),
                    nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'Shigo member');
  fname := rpad(left(fname, 80), 2, '_');
  if new.raw_user_meta_data ? 'username' then
    uname := lower(new.raw_user_meta_data->>'username');
  else
    base := lower(regexp_replace(coalesce(nullif(split_part(coalesce(new.email, ''), '@', 1), ''), fname), '[^a-zA-Z0-9_]', '', 'g'));
    base := left(rpad(base, 3, '0'), 14);
    uname := base;
    while exists (select 1 from profiles where username = uname) and n < 25 loop
      n := n + 1;
      uname := base || lpad((floor(random() * 9000) + 1000)::int::text, 4, '0');
    end loop;
    if exists (select 1 from profiles where username = uname) then uname := 'user' || substr(md5(new.id::text), 1, 12); end if;
  end if;
  insert into profiles (id, username, full_name) values (new.id, uname, fname);
  insert into user_settings (user_id) values (new.id);
  return new;
end $$;

select (select count(*) from pg_policies where schemaname = 'storage' and policyname in ('media_insert','media_read','media_delete')) as media_policies_should_be_3,
       public.safe_uuid('not-a-uuid') is null as safe_uuid_ok,
       (select count(*) from pg_trigger where tgname = 'on_auth_user_created') as signup_trigger_should_be_1;
