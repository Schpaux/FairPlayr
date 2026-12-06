// SPORT-01: a handball match ended on this device while the server cannot
// store handball yet stays here, marked as waiting for server support. It is
// never reported as synced, and once the server can store it the same create
// (same device id) and completion go through once.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { retryPendingMatchCompletion, submitMatchCompletion } from "@/lib/match/matchCompletion";
import { getPendingMatchCompletion, type MatchCompletionBody } from "@/lib/storage/pendingMatchCompletionStorage";

const MATCH_ID = "0b6f4d1e-2c3a-4b5d-8e6f-7a8b9c0d1e2f";
const BODY: MatchCompletionBody = {
  status: "completed",
  scoreFor: 14,
  scoreAgainst: 11,
  reportEnabled: false,
  runtimeState: null,
};
const CONTEXT = {
  userId: "user-1",
  needsCreate: true,
  info: { teamId: "team-1", title: "Kamp – 6. des 10:00", startsAt: "2026-12-06T09:00:00.000Z", format: "hb6" as const },
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("handball completion before and after server support", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("stays pending and marked while the server refuses the sport, then syncs once", async () => {
    const refused = vi.fn().mockResolvedValue(
      json(409, { errorCode: "SPORT_NOT_SUPPORTED", message: "Serveren støtter ikke håndball ennå." })
    );
    vi.stubGlobal("fetch", refused);

    const first = await submitMatchCompletion(MATCH_ID, BODY, "2026-12-06T09:45:00.000Z", CONTEXT);

    expect(first).toMatchObject({ status: "failed", persisted: true });
    // Only the create was tried: no completion was sent for a row that does not exist.
    expect(refused).toHaveBeenCalledTimes(1);
    const [url, init] = refused.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/matches");
    expect(JSON.parse(init.body as string)).toMatchObject({ id: MATCH_ID, format: "hb6", sport: "handball" });
    expect(getPendingMatchCompletion(MATCH_ID)).toMatchObject({
      needsCreate: true,
      waitingFor: "sport_support",
      endedAt: "2026-12-06T09:45:00.000Z",
      body: BODY,
    });

    // The server is updated: the retry creates the same row once and completes it.
    const supported = vi
      .fn()
      .mockResolvedValueOnce(json(201, { match: { id: MATCH_ID } }))
      .mockResolvedValueOnce(json(200, { match: { id: MATCH_ID, status: "completed" } }));
    vi.stubGlobal("fetch", supported);

    await expect(retryPendingMatchCompletion(MATCH_ID)).resolves.toEqual({ status: "completed" });
    expect(supported).toHaveBeenCalledTimes(2);
    const [createUrl, createInit] = supported.mock.calls[0] as [string, RequestInit];
    const [patchUrl, patchInit] = supported.mock.calls[1] as [string, RequestInit];
    expect(createUrl).toBe("/api/matches");
    expect(JSON.parse(createInit.body as string)).toMatchObject({ id: MATCH_ID, format: "hb6" });
    expect(patchUrl).toBe(`/api/matches/${MATCH_ID}`);
    // The end time is the one from the sideline, not the time it synced.
    expect(JSON.parse(patchInit.body as string)).toMatchObject({ endedAt: "2026-12-06T09:45:00.000Z" });
    expect(getPendingMatchCompletion(MATCH_ID)).toBeNull();

    // Nothing left to send: no second create.
    await expect(retryPendingMatchCompletion(MATCH_ID)).resolves.toBeNull();
    expect(supported).toHaveBeenCalledTimes(2);
  });

  it("a football match that fails for another reason is not marked as waiting for sport support", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(500, { errorCode: "MATCH_CREATE_FAILED", message: "x" })));

    await submitMatchCompletion(MATCH_ID, BODY, "2026-12-06T09:45:00.000Z", {
      ...CONTEXT,
      info: { ...CONTEXT.info, format: "7v7" },
    });

    const pending = getPendingMatchCompletion(MATCH_ID);
    expect(pending).toMatchObject({ needsCreate: true });
    expect(pending?.waitingFor).toBeUndefined();
  });

  it("drops the waiting mark when a later try fails for another reason", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(json(409, { errorCode: "SPORT_NOT_SUPPORTED", message: "x" }))
    );
    await submitMatchCompletion(MATCH_ID, BODY, "2026-12-06T09:45:00.000Z", CONTEXT);
    expect(getPendingMatchCompletion(MATCH_ID)?.waitingFor).toBe("sport_support");

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(500, { errorCode: "MATCH_CREATE_FAILED", message: "x" })));
    await retryPendingMatchCompletion(MATCH_ID);

    const pending = getPendingMatchCompletion(MATCH_ID);
    expect(pending).toMatchObject({ needsCreate: true, endedAt: "2026-12-06T09:45:00.000Z" });
    expect(pending?.waitingFor).toBeUndefined();
  });
});

