-- SPORT-01 local migration test: the minimum of Supabase the migrations use,
-- for a throwaway Postgres container. Never run against a real project.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
