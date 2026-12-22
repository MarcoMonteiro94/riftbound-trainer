/**
 * `/you` (S7, #1101): contrato do cliente com as APIs S6 (`/api/me/stats`,
 * `/api/me/matches`, `/api/me/matches/[id]`), validação dos filtros da URL e
 * formatação em inglês/UTC. Puro: sem React, DB ou backend duplicado.
 *
 * As respostas passam por Zod com projeção explícita: campos fora do contrato
 * (por exemplo e-mail, accountId ou lista de cartas) são descartados e nunca
 * chegam ao DOM.
 */
import { z } from "zod";
import { formatDuration, formatUtcDateTime, formatWinRate } from "@/lib/stats/format";
import { isLowSample } from "@/lib/stats/sample";
import { winRate } from "@/lib/stats/totals";

export const YOU_MODES = ["all", "casual", "ranked"] as const;
export type YouMode = (typeof YOU_MODES)[number];

export const YOU_PERIODS = ["30d", "season", "all"] as const;
export type YouPeriod = (typeof YOU_PERIODS)[number];

export interface YouFilters {
  readonly mode: YouMode;
  readonly period: YouPeriod;
}

export const DEFAULT_YOU_FILTERS: YouFilters = { mode: "all", period: "all" };
export const YOU_MATCH_PAGE_LIMIT = 20;

export const YOU_MODE_ERROR = "Mode must be All, Casual or Ranked.";
export const YOU_PERIOD_ERROR = "Period must be Last 30 days, Current season or All time.";

const youModeSchema = z.enum(YOU_MODES, { message: YOU_MODE_ERROR });
const youPeriodSchema = z.enum(YOU_PERIODS, { message: YOU_PERIOD_ERROR });

export interface ParamsReader {
  get(name: string): string | null;
}

export type YouFiltersParse =
  | { readonly ok: true; readonly value: YouFilters }
  | {
      readonly ok: false;
      readonly field: "mode" | "period";
      readonly error: string;
    };

/**
 * Lê `mode` (all|casual|ranked) e `period` (30d|season|all) da query string.
 * Parâmetros ausentes usam os defaults; parâmetros desconhecidos são ignorados.
 */
export function parseYouFilters(params: ParamsReader): YouFiltersParse {
  const rawMode = params.get("mode");
  const rawPeriod = params.get("period");
  let mode: YouMode = DEFAULT_YOU_FILTERS.mode;
  if (rawMode !== null) {
    const parsed = youModeSchema.safeParse(rawMode);
    if (!parsed.success) {
      return { ok: false, field: "mode", error: parsed.error.issues[0]?.message ?? YOU_MODE_ERROR };
    }
    mode = parsed.data;
  }
  let period: YouPeriod = DEFAULT_YOU_FILTERS.period;
  if (rawPeriod !== null) {
    const parsed = youPeriodSchema.safeParse(rawPeriod);
    if (!parsed.success) {
      return {
        ok: false,
        field: "period",
        error: parsed.error.issues[0]?.message ?? YOU_PERIOD_ERROR,
      };
    }
    period = parsed.data;
  }
  return { ok: true, value: { mode, period } };
}

/** Href de `/you` com filtros (defaults omitidos) e cursor opcional. */
export function youMatchesHref(filters: YouFilters, cursor?: string | null): string {
  const params = new URLSearchParams();
  if (filters.mode !== DEFAULT_YOU_FILTERS.mode) params.set("mode", filters.mode);
  if (filters.period !== DEFAULT_YOU_FILTERS.period) params.set("period", filters.period);
  if (cursor !== undefined && cursor !== null && cursor !== "") params.set("cursor", cursor);
  const query = params.toString();
  return query === "" ? "/you" : `/you?${query}`;
}

/** URL da API S6 de partidas com filtros, limite e cursor opcional. */
export function buildMatchListUrl(filters: YouFilters, cursor?: string | null): string {
  const params = new URLSearchParams();
  params.set("mode", filters.mode);
  params.set("period", filters.period);
  params.set("limit", String(YOU_MATCH_PAGE_LIMIT));
  if (cursor !== undefined && cursor !== null && cursor !== "") params.set("cursor", cursor);
  return `/api/me/matches?${params.toString()}`;
}

export function matchDetailPath(matchId: string): string {
  return `/you/matches/${encodeURIComponent(matchId)}`;
}

export function matchDetailApiUrl(matchId: string): string {
  return `/api/me/matches/${encodeURIComponent(matchId)}`;
}

const countSchema = z.number().int().min(0);

const totalsSchema = z.object({
  games: countSchema,
  wins: countSchema,
  losses: countSchema,
  winRate: z.number().nullable().optional(),
});

const streakSchema = z.object({
  kind: z.enum(["win", "loss"]),
  length: z.number().int().min(1),
});

const topDeckSchema = z.object({
  deckSource: z.enum(["starter", "saved", "custom"]),
  deckName: z.string().min(1),
  legend: z.string().min(1),
  champion: z.string().min(1),
  games: countSchema,
  wins: countSchema,
  losses: countSchema,
});

const userStatsSchema = z.object({
  games: countSchema,
  wins: countSchema,
  losses: countSchema,
  winRate: z.number().nullable().optional(),
  streak: streakSchema.nullable(),
  byMode: z.object({
    casual: totalsSchema,
    ranked: totalsSchema,
  }),
  ranked: z
    .object({
      season: z.string().min(1),
      rating: z.number(),
      peakRating: z.number(),
      games: countSchema,
      wins: countSchema,
      losses: countSchema,
      rank: z.number().int().min(1).nullable(),
    })
    .nullable(),
  topDecks: z.array(topDeckSchema),
});

export type UserStats = z.infer<typeof userStatsSchema>;
export type UserTopDeck = z.infer<typeof topDeckSchema>;
export type UserModeTotals = z.infer<typeof totalsSchema>;
export type UserRankedSummary = NonNullable<UserStats["ranked"]>;

const deckSummarySchema = z.object({
  name: z.string().min(1).optional(),
  legend: z.string().min(1),
  champion: z.string().min(1),
  source: z.enum(["starter", "saved", "custom"]).optional(),
});

const opponentSchema = z.object({
  displayName: z.string(),
  legend: z.string().min(1).optional(),
});

const matchItemSchema = z.object({
  matchId: z.string().min(1),
  mode: z.enum(["casual", "ranked"]),
  result: z.enum(["win", "loss"]),
  opponent: opponentSchema.nullable(),
  yourDeck: deckSummarySchema,
  opponentDeck: deckSummarySchema,
  durationMs: z.number().finite().min(0),
  startedAt: z.string().min(1),
  finishedAt: z.string().min(1),
  reason: z.enum(["concede", "victory"]),
  ratingDelta: z.number().nullable(),
  season: z.string().min(1),
});

const matchPageSchema = z.object({
  items: z.array(matchItemSchema),
  nextCursor: z.string().nullable(),
});

const ratingSideSchema = z.object({
  before: z.number(),
  after: z.number(),
});

const matchDetailSchema = matchItemSchema.extend({
  ratings: z
    .object({
      you: ratingSideSchema,
      opponent: ratingSideSchema,
    })
    .nullable(),
});

export type UserMatchItem = z.infer<typeof matchItemSchema>;
export type UserMatchPage = z.infer<typeof matchPageSchema>;
export type UserMatchDetail = z.infer<typeof matchDetailSchema>;
export type RatingSide = z.infer<typeof ratingSideSchema>;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function ratingSideFrom(value: unknown): RatingSide | null {
  const record = asRecord(value);
  if (record === null) return null;
  const before = finiteNumber(record.before);
  const after = finiteNumber(record.after);
  return before !== null && after !== null ? { before, after } : null;
}

function flatRatingSide(raw: Record<string, unknown>, prefix: string): RatingSide | null {
  const before = finiteNumber(raw[`${prefix}Before`]);
  const after = finiteNumber(raw[`${prefix}After`]);
  return before !== null && after !== null ? { before, after } : null;
}

/**
 * Aceita o shape documentado (`ratings: { you, opponent }`) e aliases comuns
 * de campos planos (`yourRatingBefore/After`, etc.) para facilitar a
 * integração com o PR S6 sem duplicar backend.
 */
function normalizeDetailRaw(raw: unknown): unknown {
  const record = asRecord(raw);
  if (record === null) return raw;
  const ratingsRecord = asRecord(record.ratings);
  const fromRatings =
    ratingsRecord === null
      ? null
      : (() => {
          const you = ratingSideFrom(ratingsRecord.you) ?? ratingSideFrom(ratingsRecord.your);
          const opponent = ratingSideFrom(ratingsRecord.opponent);
          return you !== null && opponent !== null ? { you, opponent } : null;
        })();
  if (fromRatings !== null) return { ...record, ratings: fromRatings };

  const you =
    ratingSideFrom(record.yourRating) ??
    ratingSideFrom(record.youRating) ??
    flatRatingSide(record, "yourRating") ??
    flatRatingSide(record, "youRating");
  const opponent =
    ratingSideFrom(record.opponentRating) ?? flatRatingSide(record, "opponentRating");
  if (you !== null && opponent !== null) {
    return { ...record, ratings: { you, opponent } };
  }
  if (record.ratings === undefined) return { ...record, ratings: null };
  return record;
}

/** Erro de API com status HTTP opcional (404 do detalhe vira estado próprio). */
export class YouApiError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = "YouApiError";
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
    throw new YouApiError("Could not reach the server.", null);
  }
  if (!response.ok) {
    throw new YouApiError("The request failed.", response.status);
  }
  try {
    return await response.json();
  } catch {
    throw new YouApiError("The server returned an invalid response.", response.status);
  }
}

export async function fetchUserStats(signal?: AbortSignal): Promise<UserStats> {
  const raw = await fetchJson("/api/me/stats", signal);
  const parsed = userStatsSchema.safeParse(raw);
  if (!parsed.success) throw new YouApiError("The stats response didn't match the contract.", 200);
  return parsed.data;
}

export async function fetchUserMatches(
  filters: YouFilters,
  cursor?: string | null,
  signal?: AbortSignal,
): Promise<UserMatchPage> {
  const raw = await fetchJson(buildMatchListUrl(filters, cursor), signal);
  const parsed = matchPageSchema.safeParse(raw);
  if (!parsed.success) {
    throw new YouApiError("The match list response didn't match the contract.", 200);
  }
  return parsed.data;
}

export async function fetchUserMatchDetail(
  matchId: string,
  signal?: AbortSignal,
): Promise<UserMatchDetail> {
  const raw = await fetchJson(matchDetailApiUrl(matchId), signal);
  const parsed = matchDetailSchema.safeParse(normalizeDetailRaw(raw));
  if (!parsed.success) {
    throw new YouApiError("The match detail response didn't match the contract.", 200);
  }
  return parsed.data;
}

export function resultLabel(result: "win" | "loss"): "Won" | "Lost" {
  return result === "win" ? "Won" : "Lost";
}

export function modeLabel(mode: "casual" | "ranked"): "Casual" | "Ranked" {
  return mode === "casual" ? "Casual" : "Ranked";
}

export function reasonLabel(reason: "concede" | "victory"): "Concede" | "Victory" {
  return reason === "concede" ? "Concede" : "Victory";
}

export function deckSourceLabel(source: "starter" | "saved" | "custom"): string {
  if (source === "starter") return "Starter deck";
  if (source === "saved") return "Saved deck";
  return "Custom deck";
}

/** `+16` / `-16` / `0`; ausente (casual) vira `—`. */
export function formatRatingDelta(delta: number | null): string {
  if (delta === null) return "—";
  if (delta > 0) return `+${delta}`;
  return String(delta);
}

/** W-L numérico com en dash (`8–4`). */
export function formatWinLoss(wins: number, losses: number): string {
  return `${wins}–${losses}`;
}

/** Percentual inteiro com denominador calculado de W-L; 0 jogos vira `—`. */
export function formatWinRateFor(wins: number, games: number): string {
  return formatWinRate(winRate(wins, games));
}

export function formatRecordAria(wins: number, losses: number): string {
  return `${wins} ${wins === 1 ? "win" : "wins"}, ${losses} ${losses === 1 ? "loss" : "losses"}`;
}

export function formatMatchDuration(durationMs: number): string {
  return formatDuration(durationMs);
}

export function formatIsoUtcDateTime(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? formatUtcDateTime(ms) : "—";
}

export function formatIsoUtcDate(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? formatUtcDateTime(ms).slice(0, 10) : "—";
}

/** `Low sample` quando o recorte tem menos de 5 jogos; senão `null`. */
export function lowSampleLabel(games: number): string | null {
  return isLowSample(games) ? "Low sample" : null;
}

export function comparableModeTotals(totals: UserModeTotals): {
  games: number;
  wins: number;
  losses: number;
} {
  return { games: totals.games, wins: totals.wins, losses: totals.losses };
}
