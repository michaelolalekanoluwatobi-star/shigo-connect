-- 0015: allow voice messages in the private chat-media bucket. Safe to run more than once.
update storage.buckets
set allowed_mime_types = array['image/jpeg','image/png','image/webp','audio/mp4','audio/webm','audio/ogg','audio/mpeg','audio/aac','audio/x-m4a'],
    file_size_limit = 10485760
where id = 'chat-media';
select id, file_size_limit, allowed_mime_types from storage.buckets where id = 'chat-media';
