"use client";

import { useEffect, useState } from "react";
import { hasLocalSavedMatchForTeam } from "@/lib/storage/matchStorage";
import { listPendingMatchCompletions } from "@/lib/storage/pendingMatchCompletionStorage";
import type { TeamStorageMode } from "@/lib/teamData/types";

export type TeamSportLock = "checking" | "open" | "locked";

/**
 * SPORT-01: whether the team's sport may still be corrected. Locked once the
 * team has a saved match: one this device knows of, or (cloud) any match the
 * server has for the team. While the server cannot be asked, a cloud team
 * stays "checking" and the sport cannot be changed (it needs the server
 * anyway) until the network is back, when it asks again. The database
 * enforces the same rule.
 */
export function useTeamSportLock(teamId: string | null, mode: TeamStorageMode): TeamSportLock {
  const [state, setState] = useState<{ teamId: string | null; lock: TeamSportLock }>({
    teamId: null,
    lock: "checking",
  });
  // Bumped when the network comes back after a failed check, to ask again.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!teamId) return;
    let cancelled = false;

    const local =
      hasLocalSavedMatchForTeam(teamId) ||
      listPendingMatchCompletions().some((record) => record.info?.teamId === teamId);

    if (local || mode !== "cloud") {
      // Set after the effect has run, so it is never a synchronous render loop.
      queueMicrotask(() => {
        if (!cancelled) setState({ teamId, lock: local ? "locked" : "open" });
      });
      return () => {
        cancelled = true;
      };
    }

    void (async () => {
      try {
        const response = await fetch(`/api/matches?teamId=${encodeURIComponent(teamId)}`);
        if (!response.ok) throw new Error(`matches ${response.status}`);
        const data = (await response.json()) as { matches?: unknown[] };
        if (!cancelled) setState({ teamId, lock: (data.matches?.length ?? 0) > 0 ? "locked" : "open" });
      } catch {
        if (cancelled) return;
        setState({ teamId, lock: "checking" });
        // Offline or a failed answer: ask again once the network is back.
        window.addEventListener("online", retry, { once: true });
      }
    })();

    function retry() {
      if (!cancelled) setAttempt((value) => value + 1);
    }

    return () => {
      cancelled = true;
      window.removeEventListener("online", retry);
    };
  }, [teamId, mode, attempt]);

  return state.teamId === teamId ? state.lock : "checking";
}
