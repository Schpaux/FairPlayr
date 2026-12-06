// SPORT-01: setting up a handball 6-er. The match follows the team's sport:
// 6-er with 2 × 20 as the suggestion, the handball court, no public share and
// no AI report in the pilot, and a guest start works without network.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MatchSetupManager } from "@/components/match/MatchSetupManager";
import type { Player, Team } from "@/domain/team";
import { getStoredMatchSetup } from "@/lib/storage/matchStorage";
import { getStoredLiveMatch } from "@/lib/storage/liveMatchStorage";
import no from "../../../messages/no.json";

const routerPush = vi.fn();

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
  useRouter: () => ({ push: routerPush }),
}));

const PLAYERS: Player[] = Array.from({ length: 9 }, (_, index) => ({
  id: `h${index + 1}`,
  name: `Spiller ${index + 1}`,
  source: "manual",
  externalProvider: null,
  externalId: null,
  isManaged: false,
  createdAt: "2026-12-06T09:00:00.000Z",
  updatedAt: "2026-12-06T09:00:00.000Z",
}));

const TEAM: Team = {
  id: "team-hb",
  name: "Håndball J10",
  sport: "handball",
  players: PLAYERS,
  createdAt: "2026-12-06T09:00:00.000Z",
  updatedAt: "2026-12-06T09:00:00.000Z",
};

const WORKSPACE = { isLoading: false, error: null, activeTeamId: TEAM.id, activeTeam: TEAM, teams: [TEAM] };

vi.mock("@/components/providers/AuthProvider", () => ({
  useAuth: () => ({ status: "unauthenticated", user: null }),
}));
vi.mock("@/components/providers/TeamWorkspaceProvider", () => ({ useTeamWorkspace: () => WORKSPACE }));
vi.mock("@/components/providers/ActiveMatchProvider", () => ({
  useActiveMatch: () => ({
    activeMatch: null,
    activeMatchHref: "/match/live?recovery=1",
    hasActiveConflict: () => false,
    forceCloseActiveMatch: vi.fn(),
    discardActiveMatch: vi.fn(),
  }),
}));

function renderManager() {
  return render(
    <NextIntlClientProvider locale="no" messages={no}>
      <MatchSetupManager />
    </NextIntlClientProvider>
  );
}

describe("MatchSetupManager for a handball team (SPORT-01)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    routerPush.mockReset();
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("offline"))));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  // The court lines themselves: PitchMarkings.handball.test.tsx (jsdom has no layout size).
  it("suggests a 6-er of 2 × 20 with strek", async () => {
    renderManager();

    await screen.findByText(`${no.sport.handball} · ${no.sport.formats.hb6}`);
    screen.getByText(no.sport.formations["hb6-wings-backs-pivot"]);
    screen.getByText("2×20 min");
  });

  it("offers only the 6-er, the handball lengths and no report or public share", async () => {
    renderManager();

    fireEvent.click(await screen.findByRole("button", { name: no.matchSetup.compact.edit }));

    expect(screen.queryByRole("switch", { name: no.matchSetup.reportToggle.label })).toBeNull();
    expect(screen.queryByText(no.matchSetup.compact.reportOff)).toBeNull();
    expect(screen.queryByText(no.matchShare.title)).toBeNull();
    expect(screen.queryByRole("button", { name: /^5v5|^5-er/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^7v7|^7-er/ })).toBeNull();
  });

  it("starts a guest handball match without network, as handball", async () => {
    renderManager();

    fireEvent.click(await screen.findByRole("button", { name: no.matchSetup.squad.selectAll }));
    fireEvent.click(await screen.findByRole("button", { name: no.matchSetup.pitch.autoFill }));
    fireEvent.click(await screen.findByRole("button", { name: no.matchSetup.startMatch }));

    await waitFor(() => expect(routerPush).toHaveBeenCalledWith("/match/live"));
    expect(fetch).not.toHaveBeenCalled();
    expect(getStoredMatchSetup()?.config).toMatchObject({ format: "hb6", sport: "handball", reportEnabled: false });
    expect(getStoredLiveMatch()).toMatchObject({
      format: "hb6",
      sport: "handball",
      regularSecondsPerHalf: 20 * 60,
    });
    expect(getStoredLiveMatch()?.onFieldPlayerIds).toHaveLength(6);
  });
});
