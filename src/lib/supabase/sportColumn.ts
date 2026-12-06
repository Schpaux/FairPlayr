/**
 * SPORT-01: true when a Supabase/PostgREST error says the `sport` column does
 * not exist (the SPORT-01 migration is not applied yet). Shared by the team
 * repository (browser) and the Spond import (server).
 */
export function isMissingSportColumnError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const message = error.message ?? "";
  if (!/sport/i.test(message)) return false;
  return error.code === "42703" || error.code === "PGRST204" || /does not exist|schema cache/i.test(message);
}
