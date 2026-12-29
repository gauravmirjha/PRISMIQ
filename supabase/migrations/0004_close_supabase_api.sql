-- Supabase publishes the public schema over a web API and grants its anon and
-- authenticated roles every privilege on new tables. PRISMIQ reaches the database
-- only through prismiq_app and the owner, so close that door. No-op elsewhere.
do $$
declare api_role text;
begin
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select from pg_roles where rolname = api_role) then
      execute format('revoke all on all tables in schema public from %I', api_role);
      execute format('revoke all on all sequences in schema public from %I', api_role);
      execute format('alter default privileges in schema public revoke all on tables from %I', api_role);
      execute format('alter default privileges in schema public revoke all on sequences from %I', api_role);
      execute format('revoke all on schema app from %I', api_role);
    end if;
  end loop;
end $$;
