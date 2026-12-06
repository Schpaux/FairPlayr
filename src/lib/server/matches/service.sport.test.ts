// SPORT-01: a handball match is never stored as football. Before the SPORT-01
// migration the database refuses "hb6" (matches_format_check): the create is
// refused as a whole (no fallback insert), and the device keeps the match.
// Once the schema supports handball, the same create (same device id)
// stores it once. Football creates are unchanged.
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/ai/match-summary", () => ({
  generateMatchSummaryByMatchId: vi.fn(),
}));

import { createManualMatch } from "@/lib/server/matches/service";

type Row = Record<string, unknown>;

/** In-memory Supabase: `matches.id` is a primary key; `handball` says whether the schema has SPORT-01. */
function fakeSupabase(tables: Record<string, Row[]>, schema: { handball: boolean; enhanced?: boolean }) {
  const inserts: Row[] = [];
  const from = (table: string) => {
    const filters: Array<(row: Row) => boolean> = [];
    let inserted: Row | null = null;
    let selected = "";
    const result = () => {
      if (inserted) {
        inserts.push(inserted);
        const rows = (tables[table] ??= []);
        if (table === "matches" && inserted.format === "hb6" && !schema.handball) {
          return Promise.resolve({
            data: null,
            error: {
              code: "23514",
              message: 'new row for relation "matches" violates check constraint "matches_format_check"',
            },
          });
        }
        if (table === "matches" && schema.enhanced === false && /started_at|format/.test(selected)) {
          return Promise.resolve({ data: null, error: { code: "42703", message: "column matches.started_at does not exist" } });
        }
        if (rows.some((row) => row.id === inserted!.id)) {
          return Promise.resolve({ data: null, error: { code: "23505", message: "duplicate key value" } });
        }
        const row = { id: `server-${rows.length + 1}`, created_at: "now", updated_at: "now", ...inserted };
        rows.push(row);
        return Promise.resolve({ data: { ...row }, error: null });
      }
      const match = (tables[table] ?? []).find((row) => filters.every((f) => f(row)));
      return Promise.resolve({ data: match ? { ...match } : null, error: null });
    };
    const builder = {
      insert: (payload: Row) => ((inserted = payload), builder),
      select: (columns = "") => ((selected = columns), builder),
      eq: (col: string, value: unknown) => (filters.push((row) => row[col] === value), builder),
      maybeSingle: result,
      single: result,
    };
    return builder;
  };
  return { client: { from } as never, inserts };
}

const MATCH_ID = "0b6f4d1e-2c3a-4b5d-8e6f-7a8b9c0d1e2f";
const HANDBALL = {
  id: MATCH_ID,
  teamId: "team-1",
  title: "Kamp – 6. des 10:00",
  startsAt: "2026-12-06T09:00:00.000Z",
  startedAt: "2026-12-06T09:00:00.000Z",
  format: "hb6" as const,
  reportEnabled: false,
  status: "draft" as const,
};

function tables() {
  return {
    matches: [] as Row[],
    team_members: [{ team_id: "team-1", user_id: "user-1" }],
    external_event_links: [] as Row[],
  };
}

describe("createManualMatch for handball (SPORT-01)", () => {
  it("refuses a handball match as a whole while the database cannot store it", async () => {
    const db = tables();
    const { client, inserts } = fakeSupabase(db, { handball: false });

    await expect(createManualMatch(client, "user-1", HANDBALL)).rejects.toMatchObject({
      code: "SPORT_NOT_SUPPORTED",
      status: 409,
    });

    // One attempt, no fallback without columns, nothing stored as football.
    expect(inserts).toHaveLength(1);
    expect(inserts[0]).toMatchObject({ format: "hb6" });
    expect(db.matches).toHaveLength(0);
  });

  it("stores it once, as handball, when the schema supports it; a repeat gets the same row", async () => {
    const db = tables();
    const before = fakeSupabase(db, { handball: false });
    await expect(createManualMatch(before.client, "user-1", HANDBALL)).rejects.toMatchObject({
      code: "SPORT_NOT_SUPPORTED",
    });

    const after = fakeSupabase(db, { handball: true });
    const created = await createManualMatch(after.client, "user-1", HANDBALL);
    const repeat = await createManualMatch(after.client, "user-1", HANDBALL);

    expect(db.matches).toHaveLength(1);
    expect(created).toMatchObject({ id: MATCH_ID, format: "hb6", sport: "handball" });
    expect(repeat).toMatchObject({ id: MATCH_ID, format: "hb6", sport: "handball" });
  });

  it("never falls back to a legacy insert for handball", async () => {
    const db = tables();
    const { client, inserts } = fakeSupabase(db, { handball: true, enhanced: false });

    await expect(createManualMatch(client, "user-1", HANDBALL)).rejects.toMatchObject({
      code: "MATCH_CREATE_FAILED",
    });
    expect(inserts).toHaveLength(1);
    expect(db.matches).toHaveLength(0);
  });

  it("creates a football match exactly as before on the old schema", async () => {
    const db = tables();
    const { client } = fakeSupabase(db, { handball: false });

    const created = await createManualMatch(client, "user-1", { ...HANDBALL, format: "7v7", reportEnabled: true });

    expect(db.matches).toHaveLength(1);
    expect(db.matches[0]).not.toHaveProperty("sport");
    expect(created).toMatchObject({ format: "7v7", sport: "football" });
  });

  it("gives a planned match without a format the team's sport: 6-er for handball, 5v5 for football", async () => {
    const t = tables() as Record<string, Row[]>;
    t.teams = [{ id: "team-1", sport: "handball" }, { id: "team-2", sport: "football" }];
    t.team_members.push({ team_id: "team-2", user_id: "user-1" });
    const db = fakeSupabase(t, { handball: true });
    const planned = { teamId: "team-1", title: "Kamp", startsAt: "2026-12-12T10:00:00.000Z", status: "upcoming" as const };

    await createManualMatch(db.client, "user-1", planned);
    await createManualMatch(db.client, "user-1", { ...planned, teamId: "team-2" });

    expect(db.inserts.map((row) => row.format)).toEqual(["hb6", "5v5"]);
  });
});

