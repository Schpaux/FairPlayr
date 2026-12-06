import { expect, test, type Page } from "@playwright/test";

// SPORT-01: one full handball 6-er journey on a phone, as a guest, through
// the real UI: create a Håndball team → set up a 6-er → Avkast → quick
// substitutions and undo while offline → close and reopen → end, and the
// playing time adds up. Plus: an existing football match (stored before
// SPORT-01, no sport) still opens and plays as before.
// Synthetic names only, no network needed for the match itself.

const NOW = "2026-12-06T10:00:00.000Z";
const SETUP_KEY = "fairplayr.matchSetup.v1";
const LIVE_KEY = "fairplayr.liveMatch.v1";
const TEAMS_KEY = "fairplayr.teams.v2";
const NAMES = ["Alva", "Bror", "Cira", "Dina", "Eli", "Frøya", "Gry", "Hedda", "Iben"];
const RESTING = /^(idle|suggestion)$/;

interface StoredLive {
  format: string;
  sport?: string;
  status: string;
  phase: string;
  onFieldPlayerIds: string[];
  benchPlayerIds: string[];
  liveSlotAssignments: Record<string, string | null>;
  playerAccumulatedMs: Record<string, number>;
  onFieldStartedAtElapsedMs: Record<string, number | null>;
  events: { type: string }[];
  clock: { startedAtMs: number | null; pausedAtMs: number | null; accumulatedPausedMs: number; isRunning: boolean };
}

async function stored(page: Page) {
  return page.evaluate(
    ({ setupKey, liveKey, teamsKey }) => ({
      setup: JSON.parse(localStorage.getItem(setupKey) ?? "null"),
      live: (JSON.parse(localStorage.getItem(liveKey) ?? "null")?.liveMatch ?? null) as unknown,
      teams: JSON.parse(localStorage.getItem(teamsKey) ?? "null"),
    }),
    { setupKey: SETUP_KEY, liveKey: LIVE_KEY, teamsKey: TEAMS_KEY }
  );
}

const live = async (page: Page) => (await stored(page)).live as StoredLive;

function lineup(match: StoredLive) {
  return {
    liveSlotAssignments: match.liveSlotAssignments,
    onFieldPlayerIds: match.onFieldPlayerIds,
    benchPlayerIds: match.benchPlayerIds,
    playerAccumulatedMs: match.playerAccumulatedMs,
    onFieldStartedAtElapsedMs: match.onFieldStartedAtElapsedMs,
  };
}

const token = (page: Page, playerId: string) => page.locator(`[data-player-id="${playerId}"]`);
const benchTile = (page: Page, playerId: string) => page.locator(`[data-bench-player-id="${playerId}"]`);
const strip = (page: Page) => page.getByTestId("live-strip");
const undoButton = (page: Page) => strip(page).getByRole("button", { name: /Angre bytte/ });
const substitutions = (match: StoredLive) => match.events.filter((event) => event.type === "substitution");

async function substitute(page: Page, out: string, incoming: string) {
  await token(page, out).click();
  await benchTile(page, incoming).click();
  await expect(strip(page)).toHaveAttribute("data-strip", "undo");
}

async function seedOnce(page: Page, data: Record<string, string>) {
  await page.addInitScript((entries) => {
    if (sessionStorage.getItem("fp-e2e-seeded")) return;
    sessionStorage.setItem("fp-e2e-seeded", "1");
    localStorage.clear();
    localStorage.setItem("fairplayr.liveUi", "sideline");
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  }, data);
}

test("handball 6-er: team, setup, avkast, offline subs and undo, reopen, end", async ({ page, context }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.clock.install({ time: new Date(NOW) });
  await seedOnce(page, {});

  // 1. Team: Håndball is chosen when the team is created.
  await page.goto("/no/team", { waitUntil: "domcontentloaded" });
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await page.getByLabel("Lagnavn").fill("Håndball J10");
  await page.getByRole("radio", { name: "Håndball" }).check();
  await page.getByRole("button", { name: "Opprett lag" }).click();
  for (const name of NAMES) {
    await page.getByLabel("Spillernavn").fill(name);
    await page.getByRole("button", { name: "Legg til spiller" }).click();
    await expect(page.getByRole("button", { name: new RegExp(`^${name}`) })).toBeVisible();
  }
  const team = (await stored(page)).teams.teams[0];
  expect(team).toMatchObject({ name: "Håndball J10", sport: "handball" });

  // 2. Setup: a 6-er with strek, 2 × 20, no public share or AI report.
  await page.goto("/no/match/setup", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Håndball · 6-er")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Med strek")).toBeVisible();
  await expect(page.getByText("2×20 min")).toBeVisible();
  await expect(page.getByText("Del kampen")).toHaveCount(0);
  await page.getByRole("button", { name: /Fyll .*automatisk/ }).first().click();
  await page.getByRole("button", { name: "Start kamp" }).click();

  // 3. Live: the handball court, and the coach starts the clock at avkast.
  await expect(page).toHaveURL(/\/no\/match\/live/);
  await expect(page.getByTestId("live-sideline")).toBeVisible({ timeout: 30_000 });
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await expect(page.locator('[data-surface="handball-court"]')).toBeVisible();
  let match = await live(page);
  expect(match).toMatchObject({ format: "hb6", sport: "handball", status: "not_started" });
  expect(match.onFieldPlayerIds).toHaveLength(6);
  const keeper = match.liveSlotAssignments["hb6-gk"]!;
  expect(keeper).toBeTruthy();

  await page.getByRole("button", { name: "Avkast", exact: true }).click();
  await page.clock.fastForward("06:00");

  // 4. Offline from here: pause, substitutions and undo all work on the device.
  await context.setOffline(true);

  // Stopped clock: no playing time runs while the coach has it stopped.
  await page.getByTestId("live-clock").click();
  await expect.poll(async () => (await live(page)).status).toBe("paused");
  const clockText = await page.getByTestId("live-clock").textContent();
  await page.clock.fastForward("03:00");
  await expect(page.getByTestId("live-clock")).toHaveText(clockText ?? "");

  // A substitution while stopped registers once, and undo restores everything.
  match = await live(page);
  const before = lineup(match);
  const courtPlayer = match.liveSlotAssignments["hb6-lb"]!;
  const firstBench = match.benchPlayerIds[0];
  await substitute(page, courtPlayer, firstBench);
  expect(substitutions(await live(page))).toHaveLength(1);
  await undoButton(page).click();
  await expect(strip(page)).toHaveAttribute("data-strip", RESTING);
  match = await live(page);
  expect(lineup(match)).toEqual(before);
  expect(substitutions(match)).toHaveLength(0);

  // Resume, then a substitution that stays once the undo window passes.
  await page.getByTestId("live-clock").click();
  await expect.poll(async () => (await live(page)).status).toBe("running");
  await substitute(page, courtPlayer, firstBench);
  await page.clock.fastForward("00:06");
  await expect(strip(page)).toHaveAttribute("data-strip", RESTING);
  await expect(undoButton(page)).toHaveCount(0);

  // A manual goalkeeper change is an ordinary substitution.
  match = await live(page);
  // A bench player who has not played yet takes over in goal.
  const newKeeper = match.benchPlayerIds.find((id) => id !== courtPlayer)!;
  await substitute(page, keeper, newKeeper);
  await page.clock.fastForward("00:06");
  await expect(strip(page)).toHaveAttribute("data-strip", RESTING);
  match = await live(page);
  expect(match.liveSlotAssignments["hb6-gk"]).toBe(newKeeper);
  expect(match.liveSlotAssignments["hb6-lb"]).toBe(firstBench);
  expect(substitutions(match)).toHaveLength(2);
  const offlineLineup = lineup(match);

  // 5. Close and reopen the app: the match comes back as it was.
  await context.setOffline(false);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("live-sideline")).toBeVisible({ timeout: 30_000 });
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await expect(page.locator('[data-surface="handball-court"]')).toBeVisible();
  match = await live(page);
  expect(match).toMatchObject({ format: "hb6", sport: "handball", status: "running" });
  expect(match.liveSlotAssignments).toEqual(offlineLineup.liveSlotAssignments);
  expect(substitutions(match)).toHaveLength(2);

  // 6. Play two more minutes and end the match (explicit, confirmed).
  await page.clock.fastForward("02:00");
  await page.getByRole("button", { name: "Kampmeny" }).click();
  await page.getByRole("button", { name: "Avslutt kampen nå" }).click();
  await page.getByRole("button", { name: "Ja, avslutt kampen" }).click();
  await expect.poll(async () => (await stored(page)).setup?.status).toBe("ended");

  // Playing time: the clock ran about 8 min 12 s (the 3 min stop is not
  // counted), six players were on court the whole time, so the minutes add
  // up to six times the match time, and nobody has more than the match.
  match = await live(page);
  expect(match.status).toBe("ended");
  const { startedAtMs, pausedAtMs, accumulatedPausedMs } = match.clock;
  const elapsedMs = pausedAtMs! - startedAtMs! - accumulatedPausedMs;
  expect(elapsedMs).toBeGreaterThanOrEqual(8 * 60_000);
  expect(elapsedMs).toBeLessThan(9 * 60_000);
  // Like the engine: closed stints plus the open stint of those on court.
  const played = (id: string) => {
    const startedAt = match.onFieldStartedAtElapsedMs[id];
    return (match.playerAccumulatedMs[id] ?? 0) + (startedAt == null ? 0 : Math.max(0, elapsedMs - startedAt));
  };
  const playerIds = [...match.onFieldPlayerIds, ...match.benchPlayerIds];
  expect(playerIds).toHaveLength(NAMES.length);
  const minutes = playerIds.map(played);
  const total = minutes.reduce((sum, value) => sum + value, 0);
  expect(Math.abs(total - 6 * elapsedMs)).toBeLessThan(6 * 1_000);
  expect(Math.max(...minutes)).toBeLessThanOrEqual(elapsedMs);
  // The keeper who started played up to the change, the new keeper after it.
  expect(played(keeper)).toBeGreaterThan(6 * 60_000);
  expect(played(newKeeper)).toBeGreaterThan(60_000);
  expect(played(keeper) + played(newKeeper)).toBeLessThanOrEqual(elapsedMs + 1_000);

  expect(errors).toEqual([]);
});

test("a football match stored before SPORT-01 still opens and plays as before", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const players = ["Frida", "Ida", "Selma", "Vilde", "Maja", "Nora", "Emma", "Thea"].map((name, index) => ({
    id: `p${index + 1}`,
    name,
    number: index + 1,
    source: "manual",
    externalProvider: null,
    externalId: null,
    isManaged: false,
    createdAt: NOW,
    updatedAt: NOW,
  }));
  const ids = players.map((player) => player.id);
  const starters = ids.slice(0, 7);
  await page.clock.install({ time: new Date(NOW) });
  // Exactly as stored by a build before SPORT-01: no sport anywhere.
  await seedOnce(page, {
    [TEAMS_KEY]: JSON.stringify({
      version: 2,
      teams: [{ id: "team-fb", name: "Lyn G12", players, createdAt: NOW, updatedAt: NOW }],
      activeTeamId: "team-fb",
    }),
    [SETUP_KEY]: JSON.stringify({
      version: 2,
      status: "active",
      serverMatchId: null,
      config: {
        id: "setup-legacy-football",
        teamId: "team-fb",
        format: "7v7",
        reportEnabled: false,
        formationId: "7v7-2-3-1",
        duration: { mode: "preset", presetId: "2x20", halves: 2, minutesPerHalf: 20, totalMinutes: 40 },
        selectedPlayerIds: ids,
        startingPlayerIds: starters,
        slotAssignments: Object.fromEntries(starters.map((id, index) => [`7v7-${index + 1}`, id])),
        createdAt: NOW,
        updatedAt: NOW,
      },
    }),
  });

  await page.goto("/no/match/live", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("live-sideline")).toBeVisible({ timeout: 30_000 });
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await expect(page.locator('[data-surface="handball-court"]')).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Avkast", exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Avspark", exact: true }).click();
  await page.clock.fastForward("05:00");
  await substitute(page, "p2", "p8");
  await page.clock.fastForward("00:06");
  await expect(strip(page)).toHaveAttribute("data-strip", RESTING);
  await page.getByRole("button", { name: "Mål for oss", exact: true }).click();
  await expect(page.getByTestId("live-score")).toHaveAttribute("aria-label", "Stilling: oss 1, dem 0");

  const match = await live(page);
  expect(match).toMatchObject({ format: "7v7", sport: "football", status: "running" });
  expect(match.onFieldPlayerIds).toContain("p8");
  expect(substitutions(match)).toHaveLength(1);
  expect(errors).toEqual([]);
});

test("new team from «Opprett nytt lag»: one sport choice, and the setup inherits handball 6-er", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await seedOnce(page, {});

  // A first (football) team, from the empty state.
  await page.goto("/no/team", { waitUntil: "domcontentloaded" });
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await page.getByLabel("Lagnavn").fill("Fotball G10");
  await page.getByRole("button", { name: "Opprett lag" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Fotball G10" })).toBeVisible();

  // Team settings: the sport is text, and no sport choice until the coach asks for a new team.
  await page.getByRole("button", { name: "Laginnstillinger" }).click();
  await expect(page.getByTestId("team-sport").getByText("Idrett: Fotball")).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);
  await page.getByRole("button", { name: "Opprett nytt lag" }).click();
  await expect(page.getByRole("radio")).toHaveCount(2);
  await page.getByLabel("Lagnavn").fill("Håndball J10");
  await page.getByRole("radio", { name: "Håndball" }).check();
  await page.getByRole("button", { name: "Opprett lag" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Håndball J10" })).toBeVisible();
  const teams = (await stored(page)).teams;
  const created = teams.teams.find((candidate: { name: string }) => candidate.name === "Håndball J10");
  expect(created).toMatchObject({ sport: "handball" });
  expect(teams.activeTeamId).toBe(created.id);
  for (const name of NAMES.slice(0, 6)) {
    await page.getByLabel("Spillernavn").fill(name);
    await page.getByRole("button", { name: "Legg til spiller" }).click();
    await expect(page.getByRole("button", { name: new RegExp(`^${name}`) })).toBeVisible();
  }

  // Setup: handball 6-er and its default length, without asking for the sport again.
  await page.goto("/no/match/setup", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Håndball · 6-er")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("2×20 min")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Håndball" })).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "Fotball" })).toHaveCount(0);
  expect(errors).toEqual([]);
});
