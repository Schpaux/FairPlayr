// SPORT-01: a Spond event is imported with the FairPlayr team's sport, never
// one read from Spond, and the import never writes the team's sport.
// Synthetic data only: no real Spond account, no real players.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/integrations/spond/crypto", () => ({
  decryptJson: vi.fn(() => ({ token: "synthetic" })),
  encryptJson: vi.fn(() => "encrypted"),
}));

const getUpcomingEvents = vi.fn();
vi.mock("@/lib/server/integrations/spond/provider", () => ({
  spondProvider: { getUpcomingEvents: (...args: unknown[]) => getUpcomingEvents(...args) },
}));

import { importSpondEventToMatch } from "@/lib/server/integrations/spond/service";

type Row = Record<string, unknown>;
interface Write {
  table: string;
  kind: "insert" | "update";
  payload: Row;
}

/**
 * In-memory Supabase. `sportColumn: false` is a database without SPORT-01;
 * `hb6` (default: same as sportColumn) says whether matches accept "hb6".
 */
function fakeSupabase(tables: Record<string, Row[]>, schema: { sportColumn: boolean; hb6?: boolean }) {
  const acceptsHb6 = schema.hb6 ?? schema.sportColumn;
  const writes: Write[] = [];
  const from = (table: string) => {
    const filters: Array<(row: Row) => boolean> = [];
    let write: Write | null = null;
    let columns = "";
    const result = () => {
      if (table === "teams" && /\bsport\b/.test(columns) && !schema.sportColumn) {
        return Promise.resolve({ data: null, error: { code: "42703", message: "column teams.sport does not exist" } });
      }
      if (write?.kind === "insert") {
        writes.push(write);
        if (table === "matches" && write.payload.format === "hb6" && !acceptsHb6) {
          return Promise.resolve({
            data: null,
            error: { code: "23514", message: 'violates check constraint "matches_format_check"' },
          });
        }
        const rows = (tables[table] ??= []);
        const row = { id: `${table}-${rows.length + 1}`, format: "5v5", ...write.payload };
        rows.push(row);
        return Promise.resolve({ data: { ...row }, error: null });
      }
      if (write?.kind === "update") {
        writes.push(write);
        return Promise.resolve({ data: null, error: null });
      }
      const match = (tables[table] ?? []).find((row) => filters.every((filter) => filter(row)));
      return Promise.resolve({ data: match ? { ...match } : null, error: null });
    };
    const builder = {
      select: (value = "") => ((columns = value), builder),
      insert: (payload: Row) => ((write = { table, kind: "insert", payload }), builder),
      update: (payload: Row) => ((write = { table, kind: "update", payload }), builder),
      eq: (column: string, value: unknown) => (filters.push((row) => row[column] === value), builder),
      maybeSingle: result,
      single: result,
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        result().then(resolve, reject),
    };
    return builder;
  };
  return { client: { from } as never, writes, tables };
}

const TEAM_ID = "team-1";
const USER_ID = "user-1";

function tables(teamSport: "football" | "handball" | null): Record<string, Row[]> {
  return {
    teams: [{ id: TEAM_ID, ...(teamSport ? { sport: teamSport } : {}) }],
    team_members: [{ team_id: TEAM_ID, user_id: USER_ID }],
    integration_connections: [
      { id: "conn-1", user_id: USER_ID, provider: "spond", credentials_encrypted: "x", status: "connected" },
    ],
    external_team_links: [{ id: "link-1", team_id: TEAM_ID, provider: "spond", external_team_id: "group-1" }],
    external_event_links: [],
    matches: [],
  };
}

beforeEach(() => {
  getUpcomingEvents.mockReset();
  // A synthetic Spond event. Its text says "fotball" on purpose: the sport is
  // never read from Spond.
  getUpcomingEvents.mockResolvedValue([
    { id: "event-1", heading: "Fotballkamp mot Testlag", startTimestamp: "2026-12-12T10:00:00.000Z" },
  ]);
});

describe("SPORT-01 Spond event import", () => {
  it("creates a 6-er for a handball team, whatever the Spond event says", async () => {
    const db = fakeSupabase(tables("handball"), { sportColumn: true });

    const result = await importSpondEventToMatch(db.client, USER_ID, TEAM_ID, "event-1");

    expect(result.alreadyImported).toBe(false);
    const matchInsert = db.writes.find((write) => write.table === "matches");
    expect(matchInsert?.payload).toMatchObject({ team_id: TEAM_ID, format: "hb6" });
    expect(db.writes.some((write) => write.table === "teams")).toBe(false);
  });

  it("creates a football match exactly as before (no format, no sport)", async () => {
    const db = fakeSupabase(tables("football"), { sportColumn: true });

    await importSpondEventToMatch(db.client, USER_ID, TEAM_ID, "event-1");

    const matchInsert = db.writes.find((write) => write.table === "matches");
    expect(matchInsert?.payload).not.toHaveProperty("format");
    expect(matchInsert?.payload).not.toHaveProperty("sport");
    expect(db.writes.some((write) => write.table === "teams")).toBe(false);
  });

  it("imports for a football team on a database without SPORT-01", async () => {
    const db = fakeSupabase(tables(null), { sportColumn: false });

    await importSpondEventToMatch(db.client, USER_ID, TEAM_ID, "event-1");

    const matchInsert = db.writes.find((write) => write.table === "matches");
    expect(matchInsert?.payload).not.toHaveProperty("format");
  });

  it("refuses a handball import on a database without SPORT-01 rather than making a football match", async () => {
    // A partly migrated state: the team reads as handball, but matches still
    // refuse "hb6".
    const db = fakeSupabase(tables("handball"), { sportColumn: true, hb6: false });

    await expect(importSpondEventToMatch(db.client, USER_ID, TEAM_ID, "event-1")).rejects.toMatchObject({
      code: "SPORT_NOT_SUPPORTED",
    });
    expect(db.tables.matches).toHaveLength(0);
    expect(db.tables.external_event_links).toHaveLength(0);
  });

  it("returns the existing match for an event imported before, without a second match", async () => {
    const db = fakeSupabase(tables("handball"), { sportColumn: true });

    const first = await importSpondEventToMatch(db.client, USER_ID, TEAM_ID, "event-1");
    const second = await importSpondEventToMatch(db.client, USER_ID, TEAM_ID, "event-1");

    expect(second).toEqual({ matchId: first.matchId, alreadyImported: true });
    expect(db.tables.matches).toHaveLength(1);
  });
});
