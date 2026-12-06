// @vitest-environment node
// SPORT-01: POST /api/matches keeps a handball format as it is, refuses an
// unknown format or a sport that does not match the format (never turning
// it into football), and treats a missing format as football 5v5 as before.
import { beforeEach, describe, expect, it, vi } from "vitest";

const createManualMatch = vi.fn();

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));

vi.mock("@/lib/server/integrations/spond/http", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/integrations/spond/http")>()),
  requireAuthenticatedSupabaseClient: async () => ({ supabase: {}, userId: "user-1" }),
}));

vi.mock("@/lib/server/matches/service", () => ({
  createManualMatch: (...args: unknown[]) => createManualMatch(...args),
  getTeamMatches: vi.fn(),
}));

const { POST } = await import("@/app/api/matches/route");

const BASE = {
  teamId: "3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e",
  title: "Kamp",
  startsAt: "2026-12-06T09:00:00.000Z",
  status: "live",
};

function post(body: Record<string, unknown>) {
  return POST(
    new Request("http://localhost/api/matches", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  );
}

beforeEach(() => {
  createManualMatch.mockReset();
  createManualMatch.mockResolvedValue({ id: "m1" });
});

describe("POST /api/matches (SPORT-01)", () => {
  it("passes a handball 6-er on as hb6", async () => {
    const response = await post({ ...BASE, format: "hb6", sport: "handball" });
    expect(response.status).toBe(201);
    expect(createManualMatch.mock.calls[0][2]).toMatchObject({ format: "hb6" });
  });

  it("leaves a missing format to the server, which uses the team's sport", async () => {
    const response = await post(BASE);
    expect(response.status).toBe(201);
    expect(createManualMatch.mock.calls[0][2]).not.toHaveProperty("format");
  });

  it("refuses an unknown format instead of making it football", async () => {
    const response = await post({ ...BASE, format: "hb7" });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ errorCode: "INVALID_PAYLOAD" });
    expect(createManualMatch).not.toHaveBeenCalled();
  });

  it("refuses a sport that does not match the format", async () => {
    expect((await post({ ...BASE, format: "hb6", sport: "football" })).status).toBe(400);
    expect((await post({ ...BASE, format: "7v7", sport: "handball" })).status).toBe(400);
    expect((await post({ ...BASE, format: "7v7", sport: "curling" })).status).toBe(400);
    expect(createManualMatch).not.toHaveBeenCalled();
  });

  it("passes the server's SPORT_NOT_SUPPORTED answer on as 409", async () => {
    const { IntegrationError } = await import("@/lib/server/integrations/spond/errors");
    createManualMatch.mockRejectedValue(new IntegrationError("SPORT_NOT_SUPPORTED", "Ikke støttet", 409));

    const response = await post({ ...BASE, format: "hb6", sport: "handball" });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ errorCode: "SPORT_NOT_SUPPORTED" });
  });
});
