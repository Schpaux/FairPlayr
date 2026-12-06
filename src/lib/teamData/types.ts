import type { Team } from "@/domain/team";
import type { Sport } from "@/domain/sport";

export type TeamStorageMode = "guest-local" | "cloud";

/** Where the last team read came from: the server, or the local mirror (read-only). */
export type TeamDataSource = "server" | "mirror" | "local";

export interface TeamRepository {
  mode: TeamStorageMode;
  /** Optional: repositories without a mirror always read their own store. */
  getDataSource?: () => TeamDataSource;
  getTeams: () => Promise<Team[]>;
  getTeam: (teamId: string) => Promise<Team | null>;
  getActiveTeamId: () => Promise<string | null>;
  setActiveTeam: (teamId: string) => Promise<string | null>;
  /** SPORT-01: `sport` omitted means football, as before. */
  createTeam: (name: string, options?: { sport?: Sport }) => Promise<Team>;
  /**
   * SPORT-01: corrects the team's sport. Refused (TEAM_SPORT_LOCKED) once the
   * team has a saved match: `hasSavedMatch` is what this device knows, and a
   * cloud team is also checked by the database.
   */
  setTeamSport: (teamId: string, sport: Sport, context: { hasSavedMatch: boolean }) => Promise<Team>;
  deleteTeam: (teamId: string) => Promise<{ deletedTeamId: string; nextActiveTeamId: string | null }>;
  renameTeam: (teamId: string, name: string) => Promise<Team>;
  addPlayer: (teamId: string, name: string) => Promise<Team>;
  renamePlayer: (teamId: string, playerId: string, name: string) => Promise<Team>;
  deletePlayer: (teamId: string, playerId: string) => Promise<Team>;
  reorderPlayer: (
    teamId: string,
    playerId: string,
    direction: "up" | "down"
  ) => Promise<Team>;
}
