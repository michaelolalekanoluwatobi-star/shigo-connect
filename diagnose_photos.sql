-- READ-ONLY photo health check. Changes nothing. Run it in the SQL Editor and send me the single result row.
select jsonb_build_object(
  'bucket', (select jsonb_build_object('exists', true, 'public', b.public, 'limit_mb', round(b.file_size_limit / 1048576.0, 1), 'types', b.allowed_mime_types) from storage.buckets b where b.id = 'chat-media'),
  'policies', (select coalesce(jsonb_agg(p.policyname order by p.policyname), '[]'::jsonb) from pg_policies p where p.schemaname = 'storage' and p.tablename = 'objects' and p.policyname like 'media_%'),
  'messages_with_photo_or_voice', (select count(*) from messages where media_path is not null),
  'messages_whose_file_is_missing', (select count(*) from messages m where m.media_path is not null and not exists (select 1 from storage.objects o where o.bucket_id = 'chat-media' and o.name = m.media_path)),
  'files_in_bucket', (select count(*) from storage.objects where bucket_id = 'chat-media'),
  'files_in_odd_folders', (select count(*) from storage.objects o where o.bucket_id = 'chat-media' and public.safe_uuid((storage.foldername(o.name))[1]) is null),
  'newest_missing', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select m.media_path, m.created_at from messages m where m.media_path is not null and not exists (select 1 from storage.objects o where o.bucket_id = 'chat-media' and o.name = m.media_path) order by m.created_at desc limit 5) x)
) as photo_health;
