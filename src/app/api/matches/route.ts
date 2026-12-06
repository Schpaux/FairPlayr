import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedSupabaseClient } from "@/lib/server/integrations/spond/http";
import { createManualMatch, getTeamMatches } from "@/lib/server/matches/service";
import type { MatchFormat, MatchStatus } from "@/lib/server/matches/types";
import { ALL_FORMATS } from "@/domain/match";
import { isSport, sportOfFormat } from "@/domain/sport";

function invalidPayload(): never {
  throw new Error("INVALID_PAYLOAD");
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function parseCreatePayload(value: unknown): {
  teamId: string;
  title: string;
  opponentName: string | null;
  startsAt: string;
  location: string | null;
  /** Missing: the server uses the team's default format (SPORT-01). */
  format?: MatchFormat;
  reportEnabled: boolean;
  status: MatchStatus;
  id?: string;
  startedAt?: string;
} {
  if (typeof value !== "object" || value === null) {
    throw new Error("INVALID_PAYLOAD");
  }

  const payload = value as Record<string, unknown>;
  const teamId = typeof payload.teamId === "string" ? payload.teamId : "";
  const title = typeof payload.title === "string" ? payload.title.trim() : "";
  const startsAt = typeof payload.startsAt === "string" ? payload.startsAt : "";
  const opponentName =
    typeof payload.opponentName === "string" && payload.opponentName.trim()
      ? payload.opponentName.trim()
      : null;
  const location =
    typeof payload.location === "string" && payload.location.trim()
      ? payload.location.trim()
      : null;
  const status = payload.status === "draft" || payload.status === "live" || payload.status === "completed"
    ? payload.status
    : "upcoming";
  // SPORT-01: a known format is kept as it is; a missing one is decided by
  // the server from the team's sport (5v5 for football, as before). An
  // unknown format is refused rather than turned into a football match, and
  // so is a sport that does not match the format.
  const format: MatchFormat | undefined =
    payload.format === undefined || payload.format === null
      ? undefined
      : (ALL_FORMATS as readonly unknown[]).includes(payload.format)
        ? (payload.format as MatchFormat)
        : invalidPayload();

  if (
    payload.sport !== undefined &&
    (!isSport(payload.sport) || (format !== undefined && payload.sport !== sportOfFormat(format)))
  ) {
    invalidPayload();
  }
  const reportEnabled = payload.reportEnabled === true;

  if (!isUuid(teamId) || !title || !startsAt || Number.isNaN(Date.parse(startsAt))) {
    throw new Error("INVALID_PAYLOAD");
  }

  // MATCH-13: a device-chosen id makes the create idempotent, and a match
  // started on the device keeps its own start time.
  const id = payload.id === undefined ? undefined : typeof payload.id === "string" ? payload.id : "";
  const startedAt =
    payload.startedAt === undefined ? undefined : typeof payload.startedAt === "string" ? payload.startedAt : "";

  if (id !== undefined && !isUuid(id)) {
    throw new Error("INVALID_PAYLOAD");
  }

  if (startedAt !== undefined && (Number.isNaN(Date.parse(startedAt)) || status === "upcoming")) {
    throw new Error("INVALID_PAYLOAD");
  }

  return {
    teamId,
    title,
    opponentName,
    startsAt,
    location,
    ...(format ? { format } : {}),
    reportEnabled,
    status,
    ...(id ? { id } : {}),
    ...(startedAt ? { startedAt } : {}),
  };
}

export async function GET(request: Request) {
  try {
    const { supabase, userId } = await requireAuthenticatedSupabaseClient();
    const requestUrl = new URL(request.url);
    const teamId = requestUrl.searchParams.get("teamId") ?? "";

    if (!isUuid(teamId)) {
      return NextResponse.json(
        {
          errorCode: "INVALID_TEAM_ID",
          message: "Ugyldig lag-id.",
        },
        { status: 400 }
      );
    }

    const matches = await getTeamMatches(supabase, userId, teamId);
    return NextResponse.json({ matches });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, userId } = await requireAuthenticatedSupabaseClient();
    const payload = parseCreatePayload(await request.json());
    const match = await createManualMatch(supabase, userId, payload);
    return NextResponse.json({ match }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "INVALID_PAYLOAD") {
      return NextResponse.json(
        {
          errorCode: "INVALID_PAYLOAD",
          message: "Ugyldig forespørsel.",
        },
        { status: 400 }
      );
    }

    return jsonError(error);
  }
}
