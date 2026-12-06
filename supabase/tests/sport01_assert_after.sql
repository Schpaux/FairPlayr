-- SPORT-01 assertions after the migration. Each block raises on failure.
\set ON_ERROR_STOP on

do $$
declare v record;
begin
  -- Existing data is football and unchanged.
  select sport, format, runtime_state ->> 'durationSeconds' as len into v
    from public.matches where id = '20000000-0000-4000-8000-000000000001';
  if v.sport <> 'football' or v.format <> '7v7' or v.len <> '2400' then
    raise exception 'old match changed: %', row_to_json(v);
  end if;
  if (select sport from public.teams where id = '10000000-0000-4000-8000-000000000001') <> 'football' then
    raise exception 'old team is not football';
  end if;
  if not exists (select 1 from public.match_shares where match_id = '20000000-0000-4000-8000-000000000001') then
    raise exception 'football share was removed';
  end if;
  raise notice 'ok: existing team, match, length and share unchanged';
end $$;

do $$
begin
  -- A team with a match keeps its sport.
  begin
    update public.teams set sport = 'handball' where id = '10000000-0000-4000-8000-000000000001';
    raise exception 'EXPECTED_FAILURE_MISSING: sport changed after a match';
  exception when raise_exception then
    if sqlerrm <> 'TEAM_SPORT_LOCKED' then raise; end if;
    raise notice 'ok: sport locked after the first match';
  end;
end $$;

-- A team without matches can be corrected to handball.
update public.teams set sport = 'handball' where id = '10000000-0000-4000-8000-000000000002';

do $$
begin
  begin
    update public.teams set sport = 'basket' where id = '10000000-0000-4000-8000-000000000002';
    raise exception 'EXPECTED_FAILURE_MISSING: unknown sport accepted';
  exception when check_violation then
    raise notice 'ok: unknown sport refused';
  end;
end $$;

-- A handball match: the sport follows the format.
insert into public.matches (id, team_id, title, starts_at, status, created_by, format)
values ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'Håndballkamp',
        now(), 'live', '00000000-0000-4000-8000-000000000001', 'hb6');

do $$
begin
  if (select sport from public.matches where id = '20000000-0000-4000-8000-000000000002') <> 'handball' then
    raise exception 'hb6 match is not handball';
  end if;
  raise notice 'ok: hb6 match stored as handball';
end $$;

-- Writing a wrong sport is corrected by the format.
update public.matches set sport = 'football' where id = '20000000-0000-4000-8000-000000000002';
do $$
begin
  if (select sport from public.matches where id = '20000000-0000-4000-8000-000000000002') <> 'handball' then
    raise exception 'sport no longer follows format';
  end if;
  raise notice 'ok: sport always follows format';
end $$;

do $$
begin
  -- The handball team is now locked as well.
  begin
    update public.teams set sport = 'football' where id = '10000000-0000-4000-8000-000000000002';
    raise exception 'EXPECTED_FAILURE_MISSING: handball team changed after a match';
  exception when raise_exception then
    if sqlerrm <> 'TEAM_SPORT_LOCKED' then raise; end if;
    raise notice 'ok: handball team locked after its first match';
  end;

  -- No public share for a handball match (also not by a direct insert).
  begin
    insert into public.match_shares (match_id, team_id, token, share_live, created_by)
    values ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002',
            repeat('b', 43), true, '00000000-0000-4000-8000-000000000001');
    raise exception 'EXPECTED_FAILURE_MISSING: handball share accepted';
  exception when raise_exception then
    if sqlerrm <> 'SHARE_NOT_AVAILABLE' then raise; end if;
    raise notice 'ok: handball share refused';
  end;
end $$;

-- An old link: a match that becomes handball loses its share, and the public
-- function finds nothing for the old token.
insert into public.matches (id, team_id, title, starts_at, status, created_by, format)
values ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 'Planlagt',
        now(), 'upcoming', '00000000-0000-4000-8000-000000000001', '5v5');
insert into public.match_shares (match_id, team_id, token, share_live, created_by)
values ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001',
        repeat('c', 43), true, '00000000-0000-4000-8000-000000000001');
-- MATCH-14 style completion with a handball state, through the real function.
select id from public.complete_match_with_goal_events(
  '20000000-0000-4000-8000-000000000003',
  '{"status":"completed","format":"hb6","score_for":3,"score_against":2,
    "runtime_state":{"format":"hb6","events":[],"updatedAt":"2026-12-06T10:00:00Z"}}'::jsonb,
  '[]'::jsonb
);

do $$
begin
  if (select sport from public.matches where id = '20000000-0000-4000-8000-000000000003') <> 'handball' then
    raise exception 'completion with hb6 did not make the match handball';
  end if;
  if exists (select 1 from public.match_shares where match_id = '20000000-0000-4000-8000-000000000003') then
    raise exception 'share kept for a handball match';
  end if;
  if public.get_public_match_share(repeat('c', 43)) is not null then
    raise exception 'old link still answers for a handball match';
  end if;
  if public.get_public_match_share(repeat('a', 43)) is null then
    raise exception 'football link stopped working';
  end if;
  raise notice 'ok: old link to a handball match finds nothing; football link still works';
end $$;

do $$
begin
  begin
    insert into public.matches (team_id, title, starts_at, created_by, format)
    values ('10000000-0000-4000-8000-000000000002', 'Ukjent', now(), '00000000-0000-4000-8000-000000000001', 'hb7');
    raise exception 'EXPECTED_FAILURE_MISSING: unknown format accepted';
  exception when check_violation then
    raise notice 'ok: unknown format refused';
  end;
end $$;

\echo 'SPORT-01 assertions passed'
