/**
 * Leaderboard Ranked (S4, #1048): validação de temporada/limite com Zod,
 * ordenação determinística, projeção pública e rótulos. Puro: sem React, DB
 * ou Next; o repositório e a rota usam estas funções.
 *
 * Ordem: rating desc, jogos desc, account id asc (o id só é usado no
 * desempate e nunca sai na projeção pública). Temporada = mês UTC `YYYY-MM`.
 */
import { z } from "zod";
import { SEASON_PATTERN, seasonFor } from "@/lib/sim/online/ranked";

export const LEADERBOARD_DEFAULT_LIMIT = 50;
export const LEADERBOARD_MAX_LIMIT = 500;
export const LEADERBOARD_PLAYER_FALLBACK = "Player";
export const LEADERBOARD_CACHE_CONTROL = "private, max-age=30, must-revalidate";

export const LEADERBOARD_SEASON_ERROR = "Season must use YYYY-MM (for example 2026-12).";
export const LEADERBOARD_LIMIT_ERROR = "Limit must be a whole number from 1 to 500.";

export interface LeaderboardEntry {
  readonly rank: number;
  readonly displayName: string;
  readonly rating: number;
  readonly peakRating: number;
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
  readonly legend: string | null;
  readonly lastMatchAt: string | null;
}

export interface LeaderboardPayload {
  readonly season: string;
  readonly currentSeason: string;
  readonly seasons: readonly string[];
  readonly entries: readonly LeaderboardEntry[];
  readonly me: LeaderboardEntry | null;
  readonly players: number;
  readonly ahead: LeaderboardEntry | null;
}

/** Linha interna da query: `accountId` é usado só para desempate/linha própria. */
export interface LeaderboardRow {
  readonly accountId: string;
  readonly displayName: string | null;
  readonly rating: number;
  readonly peakRating: number;
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
  readonly legend: string | null;
  readonly lastMatchAt: string | null;
}

export const leaderboardSeasonSchema = z.string().regex(SEASON_PATTERN, LEADERBOARD_SEASON_ERROR);

export const leaderboardLimitSchema = z
  .string()
  .regex(/^\d+$/, LEADERBOARD_LIMIT_ERROR)
  .transform((value) => Number(value))
  .pipe(
    z
      .number()
      .int(LEADERBOARD_LIMIT_ERROR)
      .min(1, LEADERBOARD_LIMIT_ERROR)
      .max(LEADERBOARD_MAX_LIMIT, LEADERBOARD_LIMIT_ERROR),
  );

export interface LeaderboardQuery {
  readonly season: string;
  readonly limit: number;
}

export type LeaderboardQueryParse =
  | { readonly ok: true; readonly value: LeaderboardQuery }
  | { readonly ok: false; readonly field: "season" | "limit"; readonly error: string };

interface ParamsReader {
  get(name: string): string | null;
}

/** Reads `season` (default: current UTC month) and `limit` (default 50, 1..500). */
export function parseLeaderboardQueryParams(
  params: ParamsReader,
  now: number = Date.now(),
): LeaderboardQueryParse {
  const rawSeason = params.get("season");
  if (rawSeason === null) {
    const rawLimit = params.get("limit");
    if (rawLimit === null)
      return { ok: true, value: { season: seasonFor(now), limit: LEADERBOARD_DEFAULT_LIMIT } };
    const limit = leaderboardLimitSchema.safeParse(rawLimit);
    if (!limit.success) {
      return {
        ok: false,
        field: "limit",
        error: limit.error.issues[0]?.message ?? LEADERBOARD_LIMIT_ERROR,
      };
    }
    return { ok: true, value: { season: seasonFor(now), limit: limit.data } };
  }
  const season = leaderboardSeasonSchema.safeParse(rawSeason);
  if (!season.success) {
    return {
      ok: false,
      field: "season",
      error: season.error.issues[0]?.message ?? LEADERBOARD_SEASON_ERROR,
    };
  }
  const rawLimit = params.get("limit");
  if (rawLimit === null) {
    return { ok: true, value: { season: season.data, limit: LEADERBOARD_DEFAULT_LIMIT } };
  }
  const limit = leaderboardLimitSchema.safeParse(rawLimit);
  if (!limit.success) {
    return {
      ok: false,
      field: "limit",
      error: limit.error.issues[0]?.message ?? LEADERBOARD_LIMIT_ERROR,
    };
  }
  return { ok: true, value: { season: season.data, limit: limit.data } };
}

/** Current season in UTC (`YYYY-MM`). */
export function currentSeason(now: number = Date.now()): string {
  return seasonFor(now);
}

const SEASON_MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/**
 * `2026-12` -> `December 2026` (UTC season, no local timezone drift).
 * Formata a partir do `YYYY-MM` validado, sem `Date.UTC` (que mapeia anos
 * 0..99 para 1900..1999) e mantendo o ano com 4 dígitos (#1115).
 */
export function seasonLabel(season: string): string {
  if (!SEASON_PATTERN.test(season)) return season;
  const [year, monthText] = season.split("-");
  const month = Number(monthText);
  return `${SEASON_MONTH_NAMES[month - 1]} ${year}`;
}

/** Deterministic order: rating desc, games desc, account id asc. */
export function compareLeaderboardRows(a: LeaderboardRow, b: LeaderboardRow): number {
  if (a.rating !== b.rating) return b.rating - a.rating;
  if (a.games !== b.games) return b.games - a.games;
  return a.accountId < b.accountId ? -1 : a.accountId > b.accountId ? 1 : 0;
}

/** Public player name with the conservative "Player" fallback. */
export function leaderboardDisplayName(raw: string | null | undefined): string {
  const trimmed = raw?.trim() ?? "";
  return trimmed === "" ? LEADERBOARD_PLAYER_FALLBACK : trimmed;
}

/** Explicit public projection: never carries the account id or any email. */
export function toLeaderboardEntry(row: LeaderboardRow, rank: number): LeaderboardEntry {
  return {
    rank,
    displayName: leaderboardDisplayName(row.displayName),
    rating: row.rating,
    peakRating: row.peakRating,
    games: row.games,
    wins: row.wins,
    losses: row.losses,
    legend: row.legend,
    lastMatchAt: row.lastMatchAt,
  };
}
