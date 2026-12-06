import { expect, test } from "@playwright/test";

test("a guest coach sets up a match, kicks off and makes a substitution", async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const externalOrigins: string[] = [];
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    externalOrigins.push(url.origin);
    return route.abort();
  });

  const now = "2026-10-22T10:00:00.000Z";
  const players = Array.from({ length: 9 }, (_, i) => ({
    id: "p" + (i + 1),
    name: "Testspiller " + (i + 1),
    number: i + 1,
    source: "manual",
    externalProvider: null,
    externalId: null,
    isManaged: false,
    createdAt: now,
    updatedAt: now,
  }));
  await page.addInitScript(({ players, now }) => {
    if (sessionStorage.getItem("fp-ci-seeded")) return;
    sessionStorage.setItem("fp-ci-seeded", "1");
    localStorage.setItem("theme", "light");
    localStorage.setItem("fairplayr.teams.v2", JSON.stringify({
      version: 2,
      activeTeamId: "ci-team",
      teams: [{ id: "ci-team", name: "Testlaget", players, createdAt: now, updatedAt: now }],
    }));
    localStorage.setItem("fairplayr.teamPrefs.v1", JSON.stringify({
      "ci-team": { format: "7v7", formationId: "7v7-2-3-1", durationPresetId: "2x20" },
    }));
  }, { players, now });

  await page.goto("/no/match/setup");
  const start = page.getByRole("button", { name: "Start kamp", exact: true });
  await expect(start).toBeDisabled();
  await page.getByRole("button", { name: "Fyll automatisk" }).click();
  await expect(start).toBeEnabled();
  await start.click();
  await expect(page).toHaveURL(/\/no\/match\/live/);

  const strip = page.getByTestId("live-strip");
  await page.getByRole("button", { name: "Avspark", exact: true }).click();
  await expect(strip).not.toHaveAttribute("data-strip", "kickoff");

  // Choose a non-goalkeeper and an actual bench player after auto-fill.
  const live = page.getByTestId("live-sideline");
  const outgoing = live.locator("[data-player-id][aria-pressed]").nth(2);
  const incoming = live.locator("[data-bench-player-id]").first();
  const incomingId = await incoming.getAttribute("data-bench-player-id");
  expect(incomingId).toBeTruthy();
  await outgoing.click();
  await expect(strip).toHaveAttribute("data-strip", "selection");
  await incoming.click();
  await expect(strip).toHaveAttribute("data-strip", "undo");
  await expect(live.locator('[data-player-id="' + incomingId + '"]')).toBeVisible();
  expect(externalOrigins).toEqual([]);
});
