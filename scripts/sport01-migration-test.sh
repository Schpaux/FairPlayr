#!/bin/sh
# SPORT-01: tests the SPORT-01 migration in a throwaway local Postgres
# container. Applies every migration in supabase/migrations up to SPORT-01,
# seeds synthetic data, checks that the old schema refuses handball, applies
# SPORT-01 (twice, to check it can be re-run) and runs the assertions.
# Never connects to Supabase or any remote database.
#
# Usage: sh scripts/sport01-migration-test.sh
# DOCKER="colima ssh -- docker" works when the host docker socket is down.
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
DOCKER=${DOCKER:-docker}
NAME=fp-sport01-pg-$$
IMAGE=${PG_IMAGE:-postgres:16-alpine}
TARGET=20261206120000_sport_handball_pilot.sql

cleanup() { $DOCKER rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

$DOCKER run -d --rm --name "$NAME" -e POSTGRES_PASSWORD=local-test-only \
  -v "$ROOT/supabase:/work:ro" "$IMAGE" >/dev/null

i=0
until $DOCKER exec "$NAME" pg_isready -U postgres >/dev/null 2>&1; do
  i=$((i + 1)); [ "$i" -gt 60 ] && { echo "postgres did not start"; exit 1; }
  sleep 1
done
sleep 2

psql() { $DOCKER exec "$NAME" psql -U postgres -v ON_ERROR_STOP=1 -q "$@"; }

psql -f /work/tests/sport01_prelude.sql
for file in $(ls "$ROOT/supabase/migrations" | sort); do
  [ "$file" = "$TARGET" ] && break
  psql -f "/work/migrations/$file" >/dev/null
done
echo "applied migrations before SPORT-01"
psql -f /work/tests/sport01_seed_before.sql
psql -f "/work/migrations/$TARGET"
psql -f "/work/migrations/$TARGET"
echo "applied SPORT-01 twice"
psql -f /work/tests/sport01_assert_after.sql
