-- Read-only checkup for notifications. Changes nothing.
select
  (select count(*) from public.push_subscriptions) as devices_registered,
  (select public_key is not null from public.push_config where id = 1) as server_keys_created,
  (select count(*) from pg_trigger where tgname in ('on_message_notify', 'on_notification_push')) as triggers_found_should_be_2,
  (select count(*) from public.notifications where created_at > now() - interval '1 day') as notifications_last_24h,
  (select count(*) from net._http_response) as server_calls_logged,
  (select jsonb_agg(jsonb_build_object('status', status_code, 'error', error_msg, 'at', created))
     from (select * from net._http_response order by created desc limit 5) r) as last_5_server_calls;
