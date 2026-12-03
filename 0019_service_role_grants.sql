-- 0019: lets the server functions (service role) read and write the tables they need. Safe to run more than once.
-- New Supabase projects do not give the service role access to tables you create yourself, which is why the founder check
-- and the plan table could not be read. The service role is only ever used by server code, never by the browser.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
select (select count(*) from public.platform_founder) as founder_rows_should_be_1, (select count(*) from public.sv_plans) as plans_created_so_far;
