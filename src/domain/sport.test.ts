// SPORT-01: the sport catalog, and how older data without a sport is read.
import { describe, expect, it } from "vitest";
import {
  ALL_FORMATS,
  FORMAT_DEFAULT_DURATION_PRESET,
  FORMAT_FIELD_COUNT,
  createMatchSetup,
  createMatchSetupWithPrefs,
  getFormationPresets,
  setMatchFormat,
  setReportEnabled,
} from "@/domain/match";
import {
  SPORT_PROFILES,
  getMatchSport,
  getSportProfile,
  normalizeSport,
  sportOfFormat,
} from "@/domain/sport";
import { createTeam, getTeamSport, setTeamSport } from "@/domain/team";
import { chooseInitialSetup } from "@/domain/matchSetupInit";

describe("sport catalog", () => {
  it("offers every football format as before, and only 6-er for handball", () => {
    expect(SPORT_PROFILES.football.formats).toEqual(["3v3", "5v5", "7v7", "9v9", "11v11"]);
    expect(SPORT_PROFILES.handball.formats).toEqual(["hb6"]);
    for (const format of ALL_FORMATS) {
      expect(getSportProfile(sportOfFormat(format)).formats).toContain(format);
    }
  });

  it("6-er is five court players and a goalkeeper, 2 × 20 as the suggestion", () => {
    expect(FORMAT_FIELD_COUNT.hb6).toBe(6);
    expect(FORMAT_DEFAULT_DURATION_PRESET.hb6).toBe("2x20");
    const [pivot, centreBack] = getFormationPresets("hb6");
    expect(pivot.slots.map((slot) => slot.position)).toEqual(["gk", "lw", "lb", "rb", "rw", "pivot"]);
    expect(centreBack.slots.map((slot) => slot.position)).toEqual(["gk", "lw", "lb", "cb", "rb", "rw"]);
    expect(pivot.slots[0].position).toBe("gk");
  });

  it("football formats and their defaults are unchanged", () => {
    expect(FORMAT_FIELD_COUNT).toMatchObject({ "3v3": 3, "5v5": 5, "7v7": 7, "9v9": 9, "11v11": 11 });
    expect(FORMAT_DEFAULT_DURATION_PRESET).toMatchObject({
      "3v3": "2x10",
      "5v5": "2x15",
      "7v7": "2x20",
      "9v9": "2x25",
      "11v11": "2x30",
    });
  });

  it("reads a missing or unknown sport as football", () => {
    expect(normalizeSport(undefined)).toBe("football");
    expect(normalizeSport("basket")).toBe("football");
    expect(getMatchSport({ format: "7v7" })).toBe("football");
    expect(getMatchSport({})).toBe("football");
    expect(getMatchSport({ format: "hb6" })).toBe("handball");
    expect(getTeamSport({})).toBe("football");
  });
});

describe("handball match setup", () => {
  it("a handball team gets a 6-er setup with its sport, 2 × 20 and no AI report", () => {
    const setup = createMatchSetupWithPrefs("team-1", {}, "handball");
    expect(setup).toMatchObject({
      sport: "handball",
      format: "hb6",
      formationId: "hb6-wings-backs-pivot",
      reportEnabled: false,
      duration: { halves: 2, minutesPerHalf: 20, totalMinutes: 40 },
    });
    expect(setReportEnabled(setup, true).reportEnabled).toBe(false);
  });

  it("ignores football defaults stored for a team that is now handball, and the reverse", () => {
    const handball = createMatchSetupWithPrefs(
      "team-1",
      { format: "7v7", formationId: "7v7-2-3-1", durationPresetId: "2x25" },
      "handball"
    );
    expect(handball).toMatchObject({ format: "hb6", duration: { totalMinutes: 40 } });

    const football = createMatchSetupWithPrefs("team-1", { format: "hb6" }, "football");
    expect(football).toMatchObject({ sport: "football", format: "5v5" });
  });

  it("keeps the coach's adjusted length: 2 × 15 is stored on the match", () => {
    const setup = createMatchSetupWithPrefs("team-1", { format: "hb6", durationPresetId: "2x15" }, "handball");
    expect(setup.duration).toMatchObject({ halves: 2, minutesPerHalf: 15, totalMinutes: 30 });
  });

  it("without a sport, a new setup is the football setup it was before", () => {
    const setup = createMatchSetupWithPrefs("team-1", {});
    expect(setup).toMatchObject({ sport: "football", format: "5v5", reportEnabled: true });
    expect(createMatchSetup("team-1")).toMatchObject({ sport: "football", format: "5v5" });
    expect(setMatchFormat(setup, "hb6")).toMatchObject({ sport: "handball", reportEnabled: false });
  });

  it("does not resume a draft of the other sport", () => {
    const footballDraft = createMatchSetupWithPrefs("team-1", { format: "7v7" });
    const initial = chooseInitialSetup({ config: footballDraft, status: "draft" }, {}, "team-1", [], {
      sport: "handball",
    });
    expect(initial.kind).toBe("fresh");
    expect(initial.kind === "fresh" && initial.setup.format).toBe("hb6");

    const sameSport = chooseInitialSetup({ config: footballDraft, status: "draft" }, {}, "team-1", [], {
      sport: "football",
    });
    expect(sameSport.kind).toBe("resume");
  });
});

describe("team sport", () => {
  it("is chosen when the team is created, football by default", () => {
    expect(createTeam("Lyn").sport).toBe("football");
    expect(createTeam("Lyn J12", "handball").sport).toBe("handball");
  });

  it("can be corrected until the first saved match, then it is locked", () => {
    const team = createTeam("Lyn J12");
    expect(setTeamSport(team, "handball", false).sport).toBe("handball");
    expect(() => setTeamSport(team, "handball", true)).toThrow("TEAM_SPORT_LOCKED");
    // Setting the same sport is not a change.
    expect(setTeamSport(team, "football", true)).toBe(team);
  });
});
