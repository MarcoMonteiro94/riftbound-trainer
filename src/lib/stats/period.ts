/**
 * Temporada e período → intervalo UTC (#1044/S3).
 *
 * Decisões conservadoras:
 * - temporada = mês UTC `YYYY-MM` (mesma regra de `seasonFor` do ranked);
 * - `7d`/`30d` são janelas móveis de dias UTC terminando em `now`;
 * - `all` não limita;
 * - `startMs` e `endMs` são ambos **inclusivos** (`startMs <= finishedAt <= endMs`);
 *   para `season`, `endMs` é o último milissegundo do mês UTC;
 * - `season` é sempre validado quando informado; só é aplicado em `period=season`
 *   (nos outros períodos o intervalo ignora o valor e devolve `season: null`).
 */
import { z } from "zod";
import { SEASON_PATTERN, seasonFor } from "@/lib/sim/online/ranked";

export { seasonFor };

export const DAY_MS = 86_400_000;
export const PERIOD_VALUES = ["7d", "30d", "season", "all"] as const;
export type StatsPeriod = (typeof PERIOD_VALUES)[number];
export const DEFAULT_STATS_PERIOD: StatsPeriod = "all";

export const STATS_PERIOD_ERROR = "Period must be one of: 7d, 30d, season, all.";
export const STATS_SEASON_ERROR = "Season must use YYYY-MM (for example 2026-12).";

export const statsPeriodSchema = z.enum(PERIOD_VALUES, { message: STATS_PERIOD_ERROR });
export const statsSeasonSchema = z.string().regex(SEASON_PATTERN, STATS_SEASON_ERROR);

export interface PeriodRange {
  readonly period: StatsPeriod;
  /** Mês UTC resolvido quando `period === "season"`; `null` nos demais. */
  readonly season: string | null;
  /** Início inclusivo em ms UTC; `null` para `all`. */
  readonly startMs: number | null;
  /** Fim inclusivo em ms UTC; `null` para `all`. */
  readonly endMs: number | null;
}

export interface PeriodParamsReader {
  get(name: string): string | null;
}

export type PeriodQueryParse =
  | { readonly ok: true; readonly value: PeriodRange }
  | { readonly ok: false; readonly field: "period" | "season"; readonly error: string };

export function isValidSeason(value: string): boolean {
  return statsSeasonSchema.safeParse(value).success;
}

/** Temporada UTC (`YYYY-MM`) para um instante; delega a `seasonFor` do ranked. */
export function defaultSeason(now: number = Date.now()): string {
  return seasonFor(now);
}

function parseSeason(season: string): { readonly year: number; readonly month: number } {
  const parsed = statsSeasonSchema.safeParse(season);
  if (!parsed.success) throw new RangeError(STATS_SEASON_ERROR);
  const [yearText, monthText] = parsed.data.split("-");
  return { year: Number(yearText), month: Number(monthText) };
}

function utcMonthStartMs(year: number, month: number): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, 1);
  date.setUTCHours(0, 0, 0, 0);
  return date.getTime();
}

/** Primeiro milissegundo do mês UTC (`YYYY-MM-01T00:00:00.000Z`). */
export function seasonStartMs(season: string): number {
  const { year, month } = parseSeason(season);
  return utcMonthStartMs(year, month);
}

/** Último milissegundo do mês UTC (`23:59:59.999` do último dia). */
export function seasonEndMs(season: string): number {
  const { year, month } = parseSeason(season);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return utcMonthStartMs(nextYear, nextMonth) - 1;
}

export interface PeriodRangeInput {
  readonly period: StatsPeriod;
  /** `YYYY-MM`; só obrigatório para `season` (default: mês UTC de `now`). */
  readonly season?: string | null;
  /** Relógio injetado (ms); default `Date.now()` só quando omitido. */
  readonly now?: number;
}

/**
 * Converte período/temporada em intervalo UTC inclusivo. Lança `RangeError`
 * com mensagem em inglês para período ou temporada inválidos.
 */
export function periodRange(input: PeriodRangeInput): PeriodRange {
  const periodParsed = statsPeriodSchema.safeParse(input.period);
  if (!periodParsed.success) throw new RangeError(STATS_PERIOD_ERROR);
  const period = periodParsed.data;
  const now = input.now ?? Date.now();
  if (!Number.isFinite(now)) throw new RangeError("now must be finite");
  const requestedSeason = input.season ?? null;
  if (requestedSeason !== null) parseSeason(requestedSeason);

  if (period === "all") {
    return { period, season: null, startMs: null, endMs: null };
  }
  if (period === "7d") {
    return { period, season: null, startMs: now - 7 * DAY_MS, endMs: now };
  }
  if (period === "30d") {
    return { period, season: null, startMs: now - 30 * DAY_MS, endMs: now };
  }
  const season = requestedSeason ?? defaultSeason(now);
  return { period, season, startMs: seasonStartMs(season), endMs: seasonEndMs(season) };
}

/** `true` quando `finishedAt` cai no intervalo inclusivo (ou `all`). */
export function isInPeriod(finishedAt: number, range: PeriodRange): boolean {
  if (!Number.isFinite(finishedAt)) throw new RangeError("finishedAt must be finite");
  if (range.startMs !== null && finishedAt < range.startMs) return false;
  if (range.endMs !== null && finishedAt > range.endMs) return false;
  return true;
}

/**
 * Lê `period` (default `all`) e `season` (validado sempre que presente;
 * default = mês UTC atual quando `period=season`) de uma query string, no
 * mesmo formato de resultado do leaderboard. Parâmetros desconhecidos são
 * ignorados (nunca aceita `accountId`/`userId` da query).
 */
export function parsePeriodQueryParams(
  params: PeriodParamsReader,
  now: number = Date.now(),
): PeriodQueryParse {
  const rawPeriod = params.get("period");
  let period: StatsPeriod = DEFAULT_STATS_PERIOD;
  if (rawPeriod !== null) {
    const parsed = statsPeriodSchema.safeParse(rawPeriod);
    if (!parsed.success) {
      return {
        ok: false,
        field: "period",
        error: parsed.error.issues[0]?.message ?? STATS_PERIOD_ERROR,
      };
    }
    period = parsed.data;
  }
  if (!Number.isFinite(now)) throw new RangeError("now must be finite");
  const rawSeason = params.get("season");
  if (rawSeason !== null) {
    const parsed = statsSeasonSchema.safeParse(rawSeason);
    if (!parsed.success) {
      return {
        ok: false,
        field: "season",
        error: parsed.error.issues[0]?.message ?? STATS_SEASON_ERROR,
      };
    }
  }
  return { ok: true, value: periodRange({ period, season: rawSeason, now }) };
}
