/**
 * `/stats` (#1133): contrato do cliente com a API autenticada
 * `/api/stats/global`, validação Zod do payload público e construção da URL
 * com os filtros da página. Puro: sem React, DB ou regra de agregração
 * duplicada; os schemas de período/modo/temporada vêm de `src/lib/stats`.
 */
import { z } from "zod";
import {
  globalStatsModeSchema,
  type GlobalStatsMode,
  type GlobalStatsPayload,
} from "@/lib/stats/global";
import { statsPeriodSchema, statsSeasonSchema, type StatsPeriod } from "@/lib/stats/period";

export interface StatsFilters {
  readonly period: StatsPeriod;
  readonly mode: GlobalStatsMode;
  readonly season: string | null;
}

export function statsApiUrl(filters: StatsFilters): string {
  const params = new URLSearchParams();
  params.set("period", filters.period);
  params.set("mode", filters.mode);
  if (filters.season !== null) params.set("season", filters.season);
  return `/api/stats/global?${params.toString()}`;
}

const countSchema = z.number().int().min(0);

const sampleRowSchema = z.object({
  games: countSchema,
  wins: countSchema,
  losses: countSchema,
  winRate: z.number().min(0).max(1).nullable(),
  lowSample: z.boolean(),
  notice: z.string().nullable(),
});

const totalsSchema = sampleRowSchema.extend({
  matches: countSchema,
  activePlayers: countSchema,
});

const modeCountSchema = z.object({
  matches: countSchema,
  activePlayers: countSchema,
});

const legendsRowSchema = sampleRowSchema.extend({ legend: z.string().min(1) });
const championsRowSchema = sampleRowSchema.extend({ champion: z.string().min(1) });
const deckPairsRowSchema = sampleRowSchema.extend({
  legend: z.string().min(1),
  champion: z.string().min(1),
});
const decksRowSchema = sampleRowSchema.extend({
  name: z.string().min(1),
  legend: z.string().min(1),
  champion: z.string().min(1),
  source: z.enum(["starter", "saved", "custom"]),
});

const distributionBucketSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  minRating: z.number().finite(),
  maxRating: z.number().finite().nullable(),
  count: countSchema,
});

const distributionSchema = z.object({
  season: statsSeasonSchema,
  totalPlayers: countSchema,
  buckets: z.array(distributionBucketSchema),
});

/** Schema explícito do payload público de `/api/stats/global` (#1102). */
export const globalStatsPayloadSchema = z.object({
  period: statsPeriodSchema,
  season: statsSeasonSchema.nullable(),
  mode: globalStatsModeSchema,
  currentSeason: statsSeasonSchema,
  periodLabel: z.string().min(1),
  totals: totalsSchema,
  byMode: z.object({
    casual: modeCountSchema,
    ranked: modeCountSchema,
  }),
  legends: z.array(legendsRowSchema),
  champions: z.array(championsRowSchema),
  deckPairs: z.array(deckPairsRowSchema),
  topDecks: z.array(decksRowSchema),
  rankedDistribution: distributionSchema.nullable(),
});

export class StatsApiError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = "StatsApiError";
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
    throw new StatsApiError("Could not reach the server.", null);
  }
  if (!response.ok) {
    throw new StatsApiError("The request failed.", response.status);
  }
  try {
    return await response.json();
  } catch {
    throw new StatsApiError("The server returned an invalid response.", response.status);
  }
}

export async function fetchGlobalStats(
  filters: StatsFilters,
  signal?: AbortSignal,
): Promise<GlobalStatsPayload> {
  const raw = await fetchJson(statsApiUrl(filters), signal);
  const parsed = globalStatsPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    throw new StatsApiError("The stats response didn't match the contract.", 200);
  }
  return parsed.data;
}
