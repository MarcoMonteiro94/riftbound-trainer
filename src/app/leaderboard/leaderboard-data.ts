/**
 * `/leaderboard` (#1133): contrato do cliente com a API autenticada
 * `/api/leaderboard`, validação Zod do payload público e construção da URL
 * com a temporada/limite resolvidos pela página. Puro: sem React, DB ou
 * regra de ranking duplicada; os schemas vêm de `src/lib/leaderboard`.
 */
import { z } from "zod";
import { leaderboardSeasonSchema, type LeaderboardPayload } from "@/lib/leaderboard";

export interface LeaderboardFilters {
  readonly season: string;
  readonly limit: number;
}

export function leaderboardApiUrl(filters: LeaderboardFilters): string {
  const params = new URLSearchParams();
  params.set("season", filters.season);
  params.set("limit", String(filters.limit));
  return `/api/leaderboard?${params.toString()}`;
}

const countSchema = z.number().int().min(0);
const lastMatchAtSchema = z.iso.datetime({ offset: true }).nullable();

const entrySchema = z.object({
  rank: z.number().int().min(1),
  displayName: z.string().min(1),
  rating: z.number().finite(),
  peakRating: z.number().finite(),
  games: countSchema,
  wins: countSchema,
  losses: countSchema,
  legend: z.string().min(1).nullable(),
  lastMatchAt: lastMatchAtSchema,
});

/** Schema explícito do payload público de `/api/leaderboard` (#1048, #1299). */
export const leaderboardPayloadSchema = z.object({
  season: leaderboardSeasonSchema,
  currentSeason: leaderboardSeasonSchema,
  seasons: z.array(leaderboardSeasonSchema),
  entries: z.array(entrySchema),
  me: entrySchema.nullable(),
  players: countSchema,
  ahead: entrySchema.nullable(),
});

export class LeaderboardApiError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = "LeaderboardApiError";
    this.status = status;
  }
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException
    ? error.name === "AbortError"
    : error !== null &&
        typeof error === "object" &&
        "name" in error &&
        (error as { name?: unknown }).name === "AbortError";
}

async function fetchJson(url: string, signal?: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal,
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new LeaderboardApiError("Could not reach the server.", null);
  }
  if (!response.ok) {
    throw new LeaderboardApiError("The request failed.", response.status);
  }
  try {
    return await response.json();
  } catch {
    throw new LeaderboardApiError("The server returned an invalid response.", response.status);
  }
}

export async function fetchLeaderboard(
  filters: LeaderboardFilters,
  signal?: AbortSignal,
): Promise<LeaderboardPayload> {
  const raw = await fetchJson(leaderboardApiUrl(filters), signal);
  const parsed = leaderboardPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    throw new LeaderboardApiError("The leaderboard response didn't match the contract.", 200);
  }
  return parsed.data;
}
