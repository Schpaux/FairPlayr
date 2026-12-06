// SPORT-01: the shared clock and playing-time engine in a handball 6-er.
// Playing time only runs while the clock runs, every substitution is one
// event, undo restores the minutes, the goalkeeper is never suggested and
// a manual goalkeeper change is a normal substitution.
import { describe, expect, it } from "vitest";
import {
  createLiveMatchFromSetup,
  getPlayerAccumulatedSeconds,
  pauseLiveMatch,
  resumeLiveMatch,
  startLiveMatch,
  type LiveMatchState,
} from "@/domain/liveMatch";
import { getFormationPresets } from "@/domain/match";
import { createSubstitutionEvent } from "@/domain/matchEvent";
import { applySubstitution, undoSubstitution } from "@/domain/substitutionUndo";
import { getLiveKeeperPlayerIds, getSubstitutionSuggestion } from "@/domain/substitutionSuggestion";
import { canSwapLivePositions, swapLivePositions } from "@/domain/positionSwap";

const T0 = 1_000_000;
const MIN = 60_000;

/** A handball 6-er (2 × 20): h1 in goal, h2–h6 on court, h7–h9 on the bench. */
function newMatch(): LiveMatchState {
  const formation = getFormationPresets("hb6")[0];
  const ids = Array.from({ length: 9 }, (_, index) => `h${index + 1}`);
  const starters = ids.slice(0, 6);
  return createLiveMatchFromSetup({
    id: "setup-hb",
    teamId: "team-hb",
    sport: "handball",
    format: "hb6",
    reportEnabled: false,
    formationId: formation.id,
    duration: { mode: "preset", presetId: "2x20", halves: 2, minutesPerHalf: 20, totalMinutes: 40 },
    selectedPlayerIds: ids,
    startingPlayerIds: starters,
    slotAssignments: Object.fromEntries(formation.slots.map((slot, index) => [slot.id, starters[index]])),
    createdAt: "2026-12-06T09:00:00.000Z",
    updatedAt: "2026-12-06T09:00:00.000Z",
  });
}

const minutes = (state: LiveMatchState, id: string, now: number) => getPlayerAccumulatedSeconds(state, id, now) / 60;

function sub(state: LiveMatchState, out: string, incoming: string, now: number) {
  const applied = applySubstitution(
    state,
    out,
    incoming,
    now,
    createSubstitutionEvent({ minute: Math.floor((now - T0) / MIN) + 1, timestampMs: now - T0, inPlayerId: incoming, outPlayerId: out })
  );
  if (!applied) throw new Error("expected a valid substitution");
  return applied;
}

describe("handball 6-er on the shared engine", () => {
  it("is a handball match with six on court and the goalkeeper in the first slot", () => {
    const state = newMatch();
    expect(state).toMatchObject({ sport: "handball", format: "hb6", halves: 2, regularSecondsPerHalf: 1200 });
    expect(state.onFieldPlayerIds).toHaveLength(6);
    expect(state.liveSlotAssignments["hb6-gk"]).toBe("h1");
  });

  it("does not count playing time while the coach has stopped the clock", () => {
    let state = startLiveMatch(newMatch(), T0);
    state = pauseLiveMatch(state, T0 + 5 * MIN);
    // A long stop (time-out, injury): nothing accrues.
    expect(minutes(state, "h2", T0 + 12 * MIN)).toBe(5);
    expect(minutes(state, "h7", T0 + 12 * MIN)).toBe(0);
    state = resumeLiveMatch(state, T0 + 12 * MIN);
    expect(minutes(state, "h2", T0 + 15 * MIN)).toBe(8);
  });

  it("registers a quick substitution exactly once, also while the clock is stopped", () => {
    let state = startLiveMatch(newMatch(), T0);
    state = pauseLiveMatch(state, T0 + 6 * MIN);
    const eventsBefore = state.events.length;
    const { state: after } = sub(state, "h3", "h7", T0 + 8 * MIN);

    expect(after.events.length).toBe(eventsBefore + 1);
    expect(after.events.filter((event) => event.type === "substitution")).toHaveLength(1);
    expect(after.onFieldPlayerIds).toContain("h7");
    expect(after.benchPlayerIds).toContain("h3");
    // The stop is not playing time for either of them.
    expect(minutes(after, "h3", T0 + 8 * MIN)).toBe(6);
    expect(minutes(after, "h7", T0 + 8 * MIN)).toBe(0);
    // The same pair again is not a valid substitution: nothing is added twice.
    expect(applySubstitution(after, "h3", "h7", T0 + 8 * MIN, after.events.at(-1) as never)).toBeNull();
  });

  it("undo gives back the exact playing time", () => {
    const running = startLiveMatch(newMatch(), T0);
    const { state, record } = sub(running, "h4", "h8", T0 + 7 * MIN);
    const undone = undoSubstitution(state, record);

    expect(minutes(undone, "h4", T0 + 10 * MIN)).toBe(10);
    expect(minutes(undone, "h8", T0 + 10 * MIN)).toBe(0);
    expect(undone.events.filter((event) => event.type === "substitution")).toHaveLength(0);
  });

  it("never suggests the goalkeeper, and suggests nothing under the 4-minute gap", () => {
    let state = startLiveMatch(newMatch(), T0);
    expect(getLiveKeeperPlayerIds(state)).toEqual(["h1"]);
    const options = { excludePlayerIds: getLiveKeeperPlayerIds(state), minGapSeconds: 240 };

    expect(getSubstitutionSuggestion(state, T0 + 3 * MIN, options)).toBeNull();
    const suggestion = getSubstitutionSuggestion(state, T0 + 6 * MIN, options);
    expect(suggestion?.outgoingPlayerId).not.toBe("h1");
    expect(suggestion?.incomingPlayerId).toMatch(/^h[789]$/);

    state = pauseLiveMatch(state, T0 + 6 * MIN);
    expect(getSubstitutionSuggestion(state, T0 + 30 * MIN, options)?.outgoingPlayerId).not.toBe("h1");
  });

  it("lets the coach change goalkeeper by hand: a bench player into goal, or a swap on court", () => {
    const running = startLiveMatch(newMatch(), T0);
    const { state } = sub(running, "h1", "h9", T0 + 10 * MIN);
    expect(state.liveSlotAssignments["hb6-gk"]).toBe("h9");
    expect(getLiveKeeperPlayerIds(state)).toEqual(["h9"]);
    expect(minutes(state, "h1", T0 + 10 * MIN)).toBe(10);

    const lbSlot = "hb6-lb";
    expect(canSwapLivePositions(state, "hb6-gk", lbSlot)).toBe(true);
    const swapped = swapLivePositions(state, "hb6-gk", lbSlot);
    expect(getLiveKeeperPlayerIds(swapped)).toEqual([state.liveSlotAssignments[lbSlot]]);
    // A position swap is not a substitution and does not touch the minutes.
    expect(swapped.events.length).toBe(state.events.length);
  });
});
