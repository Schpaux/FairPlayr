import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeSport, type Sport } from "@/domain/sport";
import { IntegrationError } from "@/lib/server/integrations/spond/errors";
import { isMissingSportColumnError } from "@/lib/supabase/sportColumn";

/**
 * SPORT-01: a FairPlayr team's sport, read on the server. A database without
 * the sport column (migration not applied) has only football teams. Any
 * other failure is an error: guessing football could make a handball team's
 * match a football match.
 */
export async function readTeamSport(supabase: SupabaseClient, teamId: string): Promise<Sport> {
  const { data, error } = await supabase
    .from("teams")
    .select("sport")
    .eq("id", teamId)
    .maybeSingle<{ sport: string | null }>();

  if (error) {
    if (isMissingSportColumnError(error)) return "football";
    throw new IntegrationError("TEAM_LOOKUP_FAILED", error.message, 500);
  }

  return normalizeSport(data?.sport);
}
