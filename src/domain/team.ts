import { DEFAULT_SPORT, type Sport } from "@/domain/sport";

export interface Player {
  id: string;
  name: string;
  number?: number;
  preferredPosition?: string;
  source: "manual" | "spond";
  externalProvider: string | null;
  externalId: string | null;
  isManaged: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Team {
  id: string;
  name: string;
  /**
   * SPORT-01: the team's sport, chosen when the team is created. Missing on
   * teams stored before SPORT-01, which are football (`getTeamSport`).
   */
  sport?: Sport;
  players: Player[];
  createdAt: string;
  updatedAt: string;
}

function nowIso() {
  return new Date().toISOString();
}

function normalizeWhitespace(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

function createId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

/** The team's sport; a team stored before SPORT-01 is football. */
export function getTeamSport(team: Pick<Team, "sport"> | null | undefined): Sport {
  return team?.sport === "handball" ? "handball" : DEFAULT_SPORT;
}

export function createTeam(name: string, sport: Sport = DEFAULT_SPORT): Team {
  const timestamp = nowIso();
  const normalizedName = normalizeWhitespace(name);

  return {
    id: createId(),
    name: normalizedName,
    sport,
    players: [],
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

/**
 * SPORT-01 pilot: the sport may be corrected only until the team's first
 * saved match. After that it is locked, so the team's matches, defaults and
 * history never disagree about the sport. Old matches keep their own sport.
 */
export function setTeamSport(team: Team, sport: Sport, hasSavedMatch: boolean): Team {
  if (getTeamSport(team) === sport) {
    return team;
  }

  if (hasSavedMatch) {
    throw new Error("TEAM_SPORT_LOCKED");
  }

  return {
    ...team,
    sport,
    updatedAt: nowIso(),
  };
}

export function renameTeam(team: Team, name: string): Team {
  return {
    ...team,
    name: normalizeWhitespace(name),
    updatedAt: nowIso(),
  };
}

export function createPlayer(name: string): Player {
  const timestamp = nowIso();
  const normalizedName = normalizeWhitespace(name);

  return {
    id: createId(),
    name: normalizedName,
    source: "manual",
    externalProvider: null,
    externalId: null,
    isManaged: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export function addPlayer(team: Team, name: string): Team {
  const normalizedName = normalizeWhitespace(name);

  return {
    ...team,
    players: [...team.players, createPlayer(normalizedName)],
    updatedAt: nowIso(),
  };
}

export function renamePlayer(team: Team, playerId: string, name: string): Team {
  const normalizedName = normalizeWhitespace(name);

  return {
    ...team,
    players: team.players.map((player) =>
      player.id === playerId
        ? {
            ...player,
            name: normalizedName,
            updatedAt: nowIso(),
          }
        : player
    ),
    updatedAt: nowIso(),
  };
}

export function deletePlayer(team: Team, playerId: string): Team {
  const player = team.players.find((candidate) => candidate.id === playerId);

  if (player?.isManaged || player?.source === "spond") {
    throw new Error("PLAYER_MANAGED");
  }

  return {
    ...team,
    players: team.players.filter((player) => player.id !== playerId),
    updatedAt: nowIso(),
  };
}

export function reorderPlayer(team: Team, playerId: string, direction: "up" | "down"): Team {
  const currentIndex = team.players.findIndex((player) => player.id === playerId);

  if (currentIndex < 0) {
    return team;
  }

  const targetIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1;

  if (targetIndex < 0 || targetIndex >= team.players.length) {
    return team;
  }

  const players = [...team.players];
  const [moved] = players.splice(currentIndex, 1);

  players.splice(targetIndex, 0, moved);

  return {
    ...team,
    players,
    updatedAt: nowIso(),
  };
}

export function hasPlayerNameConflict(
  team: Team,
  candidateName: string,
  excludePlayerId?: string
): boolean {
  const normalizedCandidate = normalizeWhitespace(candidateName).toLocaleLowerCase();

  return team.players.some((player) => {
    if (excludePlayerId && player.id === excludePlayerId) {
      return false;
    }

    return player.name.toLocaleLowerCase() === normalizedCandidate;
  });
}
