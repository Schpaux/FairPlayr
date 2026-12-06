// SPORT-01: a handball match and a handball team survive a reload, and data
// stored before SPORT-01 (no sport) reads as football, unchanged.
import { afterEach, describe, expect, it } from "vitest";
import { createLiveMatchFromSetup, startLiveMatch } from "@/domain/liveMatch";
import { getFormationPresets, type MatchSetup } from "@/domain/match";
import type { Team } from "@/domain/team";
import { getStoredLiveMatch, saveStoredLiveMatch } from "@/lib/storage/liveMatchStorage";
import {
  activateMatch,
  getStoredMatchSetup,
  hasLocalSavedMatchForTeam,
  saveMatchSetupDraft,
} from "@/lib/storage/matchStorage";
import { getStoredTeams, saveStoredTeam } from "@/lib/storage/teamStorage";
import { getMirroredTeams, saveMirroredTeams } from "@/lib/storage/cloudTeamMirrorStorage";

const formation = getFormationPresets("hb6")[0];
const ids = ["h1", "h2", "h3", "h4", "h5", "h6", "h7"];

const HANDBALL_SETUP: MatchSetup = {
  id: "setup-hb",
  teamId: "team-hb",
  sport: "handball",
  format: "hb6",
  reportEnabled: false,
  formationId: formation.id,
  duration: { mode: "preset", presetId: "2x20", halves: 2, minutesPerHalf: 20, totalMinutes: 40 },
  selectedPlayerIds: ids,
  startingPlayerIds: ids.slice(0, 6),
  slotAssignments: Object.fromEntries(formation.slots.map((slot, index) => [slot.id, ids[index]])),
  createdAt: "2026-12-06T09:00:00.000Z",
  updatedAt: "2026-12-06T09:00:00.000Z",
};

const FOOTBALL_SETUP: MatchSetup = {
  id: "setup-fb",
  teamId: "team-fb",
  format: "5v5",
  reportEnabled: false,
  formationId: "5v5-2-2",
  duration: { mode: "preset", presetId: "2x15", halves: 2, minutesPerHalf: 15, totalMinutes: 30 },
  selectedPlayerIds: ["p1", "p2", "p3", "p4", "p5", "p6"],
  startingPlayerIds: ["p1", "p2", "p3", "p4", "p5"],
  slotAssignments: { "5v5-1": "p1", "5v5-2": "p2", "5v5-3": "p3", "5v5-4": "p4", "5v5-5": "p5" },
  createdAt: "2026-04-15T10:00:00.000Z",
  updatedAt: "2026-04-15T10:00:00.000Z",
};

afterEach(() => {
  window.localStorage.clear();
});

describe("SPORT-01 live match storage", () => {
  it("restores a running handball 6-er with its format, sport and match length", () => {
    saveStoredLiveMatch(startLiveMatch(createLiveMatchFromSetup(HANDBALL_SETUP), 1_000_000));

    const restored = getStoredLiveMatch();
    expect(restored).toMatchObject({
      format: "hb6",
      sport: "handball",
      halves: 2,
      regularSecondsPerHalf: 20 * 60,
      durationSeconds: 40 * 60,
    });
    expect(restored?.onFieldPlayerIds).toHaveLength(6);
  });

  it("reads a football live state stored without a sport as football", () => {
    const state = createLiveMatchFromSetup(FOOTBALL_SETUP);
    const { sport: _omitted, ...legacy } = state;
    void _omitted;
    saveStoredLiveMatch(state);
    const envelope = JSON.parse(window.localStorage.getItem("fairplayr.liveMatch.v1")!);
    window.localStorage.setItem("fairplayr.liveMatch.v1", JSON.stringify({ ...envelope, liveMatch: legacy }));

    const restored = getStoredLiveMatch();
    expect(restored?.format).toBe("5v5");
    expect(restored?.sport).toBe("football");
  });
});

describe("SPORT-01 match setup storage", () => {
  it("keeps a handball setup as handball and locks the team's sport once started", () => {
    expect(saveMatchSetupDraft(HANDBALL_SETUP)).toBe(true);
    expect(getStoredMatchSetup()?.config).toMatchObject({ format: "hb6", sport: "handball" });
    expect(hasLocalSavedMatchForTeam("team-hb")).toBe(false);

    activateMatch(HANDBALL_SETUP);
    expect(hasLocalSavedMatchForTeam("team-hb")).toBe(true);
    expect(hasLocalSavedMatchForTeam("team-fb")).toBe(false);
  });

  it("reads a football setup stored without a sport as football", () => {
    saveMatchSetupDraft(FOOTBALL_SETUP);
    expect(getStoredMatchSetup()?.config).toMatchObject({ format: "5v5", sport: "football" });
  });
});

describe("SPORT-01 team storage", () => {
  const team = (sport?: Team["sport"]): Team => ({
    id: `team-${sport ?? "legacy"}`,
    name: "Lag",
    ...(sport ? { sport } : {}),
    players: [],
    createdAt: "2026-12-06T09:00:00.000Z",
    updatedAt: "2026-12-06T09:00:00.000Z",
  });

  it("keeps the sport of a local team, and a team without one stays without", () => {
    saveStoredTeam(team("handball"));
    saveStoredTeam(team());

    const stored = getStoredTeams();
    expect(stored.find((entry) => entry.id === "team-handball")?.sport).toBe("handball");
    expect(stored.find((entry) => entry.id === "team-legacy")?.sport).toBeUndefined();
  });

  it("keeps the sport in the signed-in offline mirror", () => {
    saveMirroredTeams("user-1", [team("handball"), team()]);

    const mirrored = getMirroredTeams("user-1");
    expect(mirrored?.find((entry) => entry.id === "team-handball")?.sport).toBe("handball");
    expect(mirrored?.find((entry) => entry.id === "team-legacy")?.sport ?? "football").toBe("football");
  });
});
