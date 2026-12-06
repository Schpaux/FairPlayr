-- SPORT-01: handball pilot (6-er). Additive only.
--
-- * teams.sport and matches.sport, 'football' or 'handball', default
--   'football'. Every existing team and match is football, as before.
-- * matches.format also accepts 'hb6' (handball 6-er: five court players and
--   a goalkeeper). A database without this migration refuses 'hb6' through
--   the old matches_format_check, so a handball match can never be stored as
--   a football match: the app keeps it on the device until this is applied.
-- * matches.sport follows matches.format (trigger), so the two can never
--   disagree and the app never has to write the sport of a match. A check
--   constraint states the same rule.
-- * A team's sport is locked once the team has a match that is not a
--   discarded placeholder (trigger). Matches keep the sport, format and
--   runtime state (with the match length) they were played with.
-- * Handball matches are not shared publicly in the pilot: a share row for a
--   handball match is refused, and a match that becomes handball loses any
--   share it had, so an old link or a direct call to get_public_match_share
--   finds nothing.
--
-- The match length is stored on the match as before: runtime_state
-- (halves, regularSecondsPerHalf, durationSeconds) from the first live write.
--
-- NOT APPLIED. Review, then apply with explicit approval. Tested locally in a
-- throwaway Postgres container only (scripts/sport01-migration-test.sh).

begin;

alter table public.teams
  add column if not exists sport text not null default 'football';

alter table public.matches
  add column if not exists sport text not null default 'football';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'teams_sport_check') then
    alter table public.teams
      add constraint teams_sport_check check (sport in ('football', 'handball'));
  end if;

  if not exists (select 1 from pg_constraint where conname = 'matches_sport_check') then
    alter table public.matches
      add constraint matches_sport_check check (sport in ('football', 'handball'));
  end if;
end $$;

-- The format check gains the handball format. Dropped and re-added inside
-- this transaction, so no row is ever unchecked.
alter table public.matches drop constraint if exists matches_format_check;
alter table public.matches
  add constraint matches_format_check
  check (format in ('3v3', '5v5', '7v7', '9v9', '11v11', 'hb6'));

create or replace function public.sport_of_match_format(p_format text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case when p_format = 'hb6' then 'handball' else 'football' end;
$$;

-- The sport of a match always follows its format.
create or replace function public.matches_derive_sport()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.sport := public.sport_of_match_format(new.format);
  return new;
end;
$$;

drop trigger if exists matches_derive_sport on public.matches;
create trigger matches_derive_sport
before insert or update of format, sport on public.matches
for each row
execute function public.matches_derive_sport();

-- Existing rows: every format there is a football format, so this changes
-- nothing; it only makes the rule hold before the constraint is added.
update public.matches
   set sport = public.sport_of_match_format(format)
 where sport is distinct from public.sport_of_match_format(format);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'matches_sport_follows_format') then
    alter table public.matches
      add constraint matches_sport_follows_format
      check (sport = case when format = 'hb6' then 'handball' else 'football' end);
  end if;
end $$;

-- A team's sport can be corrected until its first match. Discarded planned
-- placeholders do not count.
create or replace function public.teams_lock_sport()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.sport is distinct from old.sport and exists (
    select 1
      from public.matches m
     where m.team_id = new.id
       and m.discarded_at is null
  ) then
    raise exception 'TEAM_SPORT_LOCKED' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists teams_lock_sport on public.teams;
create trigger teams_lock_sport
before update of sport on public.teams
for each row
execute function public.teams_lock_sport();

-- SPORT-01 pilot: no public share for handball matches.
create or replace function public.match_shares_refuse_handball()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if exists (
    select 1 from public.matches m where m.id = new.match_id and m.sport = 'handball'
  ) then
    raise exception 'SHARE_NOT_AVAILABLE' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists match_shares_refuse_handball on public.match_shares;
create trigger match_shares_refuse_handball
before insert or update on public.match_shares
for each row
execute function public.match_shares_refuse_handball();

create or replace function public.matches_drop_handball_shares()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.sport = 'handball' and old.sport is distinct from new.sport then
    delete from public.match_shares where match_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists matches_drop_handball_shares on public.matches;
create trigger matches_drop_handball_shares
after update of format, sport on public.matches
for each row
execute function public.matches_drop_handball_shares();

-- Trigger functions are only run by their triggers; nobody calls them.
revoke all on function public.matches_derive_sport() from public, anon, authenticated;
revoke all on function public.teams_lock_sport() from public, anon, authenticated;
revoke all on function public.match_shares_refuse_handball() from public, anon, authenticated;
revoke all on function public.matches_drop_handball_shares() from public, anon, authenticated;

commit;

-- Ask PostgREST to reload its schema cache, so the new columns are visible at once.
notify pgrst, 'reload schema';
