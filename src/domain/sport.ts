/**
 * SPORT-01: the sports FairPlayr supports, and what each one offers.
 *
 * One small overview in code, not a rules editor: per sport the formats, the
 * suggested match length, the positions and the playing surface. Everything
 * else (clock, tokens, bench, substitutions, undo, playing time) is shared.
 *
 * Compatibility: a team or match without a sport is football. Football keeps
 * every format id, formation and duration it had before SPORT-01.
 */

import type { MatchDurationPresetId, MatchFormat } from "@/domain/match";

export type Sport = "football" | "handball";

export const ALL_SPORTS: readonly Sport[] = ["football", "handball"];

/** What a team or match without a stored sport is. */
export const DEFAULT_SPORT: Sport = "football";

/** The surface the pitch component draws for a sport. */
export type PlayingSurface = "football-pitch" | "handball-court";

/**
 * Handball positions, in Norwegian handball terms (labels live in
 * messages/*.json under `positions`): målvakt, venstre/høyre kant,
 * venstre/høyre back, midtback and strek.
 */
export type HandballPosition = "gk" | "lw" | "lb" | "cb" | "rb" | "rw" | "pivot";

export interface SportProfile {
  sport: Sport;
  /** Formats offered for this sport, in the order the UI shows them. */
  formats: readonly MatchFormat[];
  /** Format a new team of this sport starts with. */
  defaultFormat: MatchFormat;
  /** Duration presets offered for this sport. Suggestions, always adjustable. */
  durationPresets: readonly MatchDurationPresetId[];
  surface: PlayingSurface;
}

export const SPORT_PROFILES: Record<Sport, SportProfile> = {
  football: {
    sport: "football",
    formats: ["3v3", "5v5", "7v7", "9v9", "11v11"],
    defaultFormat: "5v5",
    durationPresets: ["2x10", "2x15", "2x20", "2x25", "2x30"],
    surface: "football-pitch",
  },
  handball: {
    sport: "handball",
    // SPORT-01 pilot: 6-er only (five court players and a goalkeeper).
    // 4-er, 5-er and 7-er come in a later delivery.
    formats: ["hb6"],
    defaultFormat: "hb6",
    durationPresets: ["2x15", "2x20", "2x25"],
    surface: "handball-court",
  },
};

export function isSport(value: unknown): value is Sport {
  return value === "football" || value === "handball";
}

/** A stored or received sport; anything missing or unknown reads as football. */
export function normalizeSport(value: unknown): Sport {
  return isSport(value) ? value : DEFAULT_SPORT;
}

/** The sport a format belongs to. Every format belongs to exactly one sport. */
export function sportOfFormat(format: MatchFormat): Sport {
  return format === "hb6" ? "handball" : "football";
}

export function isFormatForSport(format: MatchFormat, sport: Sport): boolean {
  return sportOfFormat(format) === sport;
}

export function getSportProfile(sport: Sport | null | undefined): SportProfile {
  return SPORT_PROFILES[normalizeSport(sport)];
}

/**
 * The sport of a stored match: its own `sport` when it has one, else the
 * sport of its format (older matches: football). Never guessed from the team,
 * so an old match keeps the sport it was played in.
 */
export function getMatchSport(match: { sport?: unknown; format?: unknown }): Sport {
  if (isSport(match.sport)) {
    return match.sport;
  }

  return match.format === "hb6" ? "handball" : DEFAULT_SPORT;
}
