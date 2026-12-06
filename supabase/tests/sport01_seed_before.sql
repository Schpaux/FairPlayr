-- State of a production-like database before SPORT-01: one football team with
-- a completed match and a public share. Synthetic data only.
insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000001', 'coach@example.test');
insert into public.profiles (id) values ('00000000-0000-4000-8000-000000000001');
insert into public.teams (id, name, owner_id) values
  ('10000000-0000-4000-8000-000000000001', 'Fotballaget', '00000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000002', 'Nytt lag', '00000000-0000-4000-8000-000000000001');
insert into public.matches (id, team_id, title, starts_at, status, created_by, format, runtime_state)
values ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Gammel kamp',
        '2026-10-01T10:00:00Z', 'completed', '00000000-0000-4000-8000-000000000001', '7v7',
        '{"format":"7v7","halves":2,"regularSecondsPerHalf":1200,"durationSeconds":2400}'::jsonb);
insert into public.match_shares (match_id, team_id, token, share_summary, created_by)
values ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001',
        repeat('a', 43), true, '00000000-0000-4000-8000-000000000001');

-- Before SPORT-01 the database refuses a handball match: it can never be
-- stored as football.
do $$
begin
  begin
    insert into public.matches (team_id, title, starts_at, created_by, format)
    values ('10000000-0000-4000-8000-000000000001', 'Håndball før migrering', now(),
            '00000000-0000-4000-8000-000000000001', 'hb6');
    raise exception 'EXPECTED_FAILURE_MISSING: hb6 accepted before SPORT-01';
  exception when check_violation then
    raise notice 'ok: hb6 refused before SPORT-01 (check_violation)';
  end;
end $$;
