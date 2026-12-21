/**
 * Estatísticas globais (S8 do plano #1044): contratos, validação Zod dos
 * filtros, amostra mínima e buckets de rating. Puro: sem React, DB, rede ou
 * relógio implícito (o tempo é injetado via `now`, como no leaderboard).
 *
 * Os agregados globais nunca carregam identidade: sem accountId/UUID/e-mail,
 * sem deckId e sem lista de cartas. O win rate só aparece com n >= 20 jogos
 * (lado de partida); abaixo disso `winRate` é `null` e `notice` diz
 * "Not enough games yet"; n < 5 também marca `lowSample`.
 */
import { z } from "zod";
import {
  parsePeriodQueryParams,
  seasonFor,
  statsSeasonSchema,
  type PeriodParamsReader,
  type StatsPeriod,
} from "./period";
import { sampleNotice, withSampleThresholds } from "./sample";
import type { StatsDeckSource } from "./types";

export const GLOBAL_STATS_CACHE_CONTROL = "private, max-age=30, must-revalidate";
export const GLOBAL_STATS_TOP_LIMIT = 10;

export const GLOBAL_STATS_MODES = ["all", "casual", "ranked"] as const;
export type GlobalStatsMode = (typeof GLOBAL_STATS_MODES)[number];
export const DEFAULT_GLOBAL_STATS_MODE: GlobalStatsMode = "all";
export const GLOBAL_STATS_MODE_ERROR = "Mode must be one of: all, casual, ranked.";

export const globalStatsModeSchema = z.enum(GLOBAL_STATS_MODES, {
  message: GLOBAL_STATS_MODE_ERROR,
});

export interface GlobalStatsQuery {
  readonly period: StatsPeriod;
  /** Temporada resolvida só em `period=season`; `null` nos demais períodos. */
  readonly season: string | null;
  readonly mode: GlobalStatsMode;
  /** Limites UTC inclusivos em ms; `null` em `all`. */
  readonly startMs: number | null;
  readonly endMs: number | null;
  /** Mês UTC do relógio do servidor; default dos filtros de temporada. */
  readonly currentSeason: string;
  /** Temporada usada na distribuição de rating (selecionada ou atual). */
  readonly rankedSeason: string;
}

export type GlobalStatsQueryParse =
  | { readonly ok: true; readonly value: GlobalStatsQuery }
  | { readonly ok: false; readonly field: "period" | "season" | "mode"; readonly error: string };

/**
 * Lê `period`, `season` e `mode` da query string. Valores desconhecidos são
 * ignorados (autorização nunca vem da query). Erros voltam em inglês.
 */
export function parseGlobalStatsQueryParams(
  params: PeriodParamsReader,
  now: number = Date.now(),
): GlobalStatsQueryParse {
  const periodParsed = parsePeriodQueryParams(params, now);
  if (!periodParsed.ok) return periodParsed;

  const rawMode = params.get("mode");
  let mode: GlobalStatsMode = DEFAULT_GLOBAL_STATS_MODE;
  if (rawMode !== null) {
    const parsedMode = globalStatsModeSchema.safeParse(rawMode);
    if (!parsedMode.success) {
      return {
        ok: false,
        field: "mode",
        error: parsedMode.error.issues[0]?.message ?? GLOBAL_STATS_MODE_ERROR,
      };
    }
    mode = parsedMode.data;
  }

  const range = periodParsed.value;
  const currentSeason = seasonFor(now);
  const season = range.period === "season" ? range.season : null;
  return {
    ok: true,
    value: {
      period: range.period,
      season,
      mode,
      startMs: range.startMs,
      endMs: range.endMs,
      currentSeason,
      rankedSeason: season ?? currentSeason,
    },
  };
}

export interface GlobalStatsSampleRow {
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
  readonly winRate: number | null;
  readonly lowSample: boolean;
  readonly notice: string | null;
}

export interface GlobalStatsTotals extends GlobalStatsSampleRow {
  readonly matches: number;
  readonly activePlayers: number;
}

function assertNonNegativeInteger(value: number, name: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer`);
  }
}

/** W-L + amostra mínima (n >= 20 para win rate, n < 5 low sample). */
export function globalStatsSample(wins: number, games: number): GlobalStatsSampleRow {
  assertNonNegativeInteger(games, "games");
  assertNonNegativeInteger(wins, "wins");
  if (wins > games) throw new RangeError("wins must be between 0 and games");
  const sample = withSampleThresholds({ games, wins, losses: games - wins });
  return { ...sample, notice: sampleNotice(games) };
}

/**
 * Totais globais: cada partida finalizada soma um lado vencedor e um lado
 * derrotado, então o total de lados é `2 * matches` (um W e um L por partida).
 */
export function globalStatsTotals(matches: number, activePlayers: number): GlobalStatsTotals {
  assertNonNegativeInteger(matches, "matches");
  assertNonNegativeInteger(activePlayers, "activePlayers");
  const games = matches * 2;
  return { matches, activePlayers, ...globalStatsSample(matches, games) };
}

export interface GlobalStatsModeCount {
  readonly matches: number;
  readonly activePlayers: number;
}

export interface GlobalStatsLegendsRow extends GlobalStatsSampleRow {
  readonly legend: string;
}

export interface GlobalStatsChampionsRow extends GlobalStatsSampleRow {
  readonly champion: string;
}

export interface GlobalStatsDeckPairsRow extends GlobalStatsSampleRow {
  readonly legend: string;
  readonly champion: string;
}

export interface GlobalStatsDecksRow extends GlobalStatsSampleRow {
  readonly name: string;
  readonly legend: string;
  readonly champion: string;
  readonly source: StatsDeckSource;
}

/** Ordem de origem dos decks na projeção pública (nunca expõe deckId). */
export function publicDeckSource(raw: string): StatsDeckSource {
  return raw === "starter" || raw === "saved" ? raw : "custom";
}

export interface StatsRowInput {
  readonly games: number;
  readonly wins: number;
}

export function toLegendsRow(legend: string, row: StatsRowInput): GlobalStatsLegendsRow {
  return { legend, ...globalStatsSample(row.wins, row.games) };
}

export function toChampionsRow(champion: string, row: StatsRowInput): GlobalStatsChampionsRow {
  return { champion, ...globalStatsSample(row.wins, row.games) };
}

export function toDeckPairsRow(
  legend: string,
  champion: string,
  row: StatsRowInput,
): GlobalStatsDeckPairsRow {
  return { legend, champion, ...globalStatsSample(row.wins, row.games) };
}

export function toDecksRow(
  deck: {
    readonly name: string;
    readonly legend: string;
    readonly champion: string;
    readonly source: string;
  },
  row: StatsRowInput,
): GlobalStatsDecksRow {
  return {
    name: deck.name,
    legend: deck.legend,
    champion: deck.champion,
    source: publicDeckSource(deck.source),
    ...globalStatsSample(row.wins, row.games),
  };
}

export const RATING_BUCKET_WIDTH = 100;
export const RATING_BUCKET_FLOOR = 1000;
export const RATING_BUCKET_CEILING = 1600;

export interface GlobalStatsRatingBucket {
  readonly key: string;
  readonly label: string;
  readonly minRating: number;
  readonly maxRating: number | null;
  readonly count: number;
}

export const RATING_BUCKET_DEFINITIONS = [
  { key: "under-1000", label: "Under 1000", minRating: 0, maxRating: 999 },
  { key: "1000-1099", label: "1000–1099", minRating: 1000, maxRating: 1099 },
  { key: "1100-1199", label: "1100–1199", minRating: 1100, maxRating: 1199 },
  { key: "1200-1299", label: "1200–1299", minRating: 1200, maxRating: 1299 },
  { key: "1300-1399", label: "1300–1399", minRating: 1300, maxRating: 1399 },
  { key: "1400-1499", label: "1400–1499", minRating: 1400, maxRating: 1499 },
  { key: "1500-1599", label: "1500–1599", minRating: 1500, maxRating: 1599 },
  { key: "1600-plus", label: "1600+", minRating: 1600, maxRating: null },
] as const;

export interface GlobalStatsDistribution {
  readonly season: string;
  readonly totalPlayers: number;
  readonly buckets: readonly GlobalStatsRatingBucket[];
}

/** Bucket de rating (largura 100, piso 1000, topo aberto 1600+). */
export function ratingBucketKey(rating: number): string {
  if (!Number.isFinite(rating)) throw new RangeError("rating must be finite");
  if (rating < RATING_BUCKET_FLOOR) return "under-1000";
  if (rating >= RATING_BUCKET_CEILING) return "1600-plus";
  const floor = Math.floor(rating / RATING_BUCKET_WIDTH) * RATING_BUCKET_WIDTH;
  return `${floor}-${floor + RATING_BUCKET_WIDTH - 1}`;
}

/** Monta os buckets fixos (incluindo zeros) a partir das contagens SQL. */
export function buildRankedDistribution(
  season: string,
  counts: readonly { readonly bucket: string; readonly count: number }[],
): GlobalStatsDistribution {
  const known = new Map<string, (typeof RATING_BUCKET_DEFINITIONS)[number]>(
    RATING_BUCKET_DEFINITIONS.map((bucket) => [bucket.key, bucket]),
  );
  const totals = new Map<string, number>(
    RATING_BUCKET_DEFINITIONS.map((bucket) => [bucket.key, 0]),
  );
  let totalPlayers = 0;
  for (const row of counts) {
    if (!known.has(row.bucket)) throw new RangeError(`unknown rating bucket: ${row.bucket}`);
    if (!Number.isInteger(row.count) || row.count < 0) {
      throw new RangeError("bucket count must be a non-negative integer");
    }
    totals.set(row.bucket, (totals.get(row.bucket) ?? 0) + row.count);
    totalPlayers += row.count;
  }
  return {
    season,
    totalPlayers,
    buckets: RATING_BUCKET_DEFINITIONS.map((bucket) => ({
      ...bucket,
      count: totals.get(bucket.key) ?? 0,
    })),
  };
}

export interface GlobalStatsPayload {
  readonly period: StatsPeriod;
  readonly season: string | null;
  readonly mode: GlobalStatsMode;
  readonly currentSeason: string;
  readonly periodLabel: string;
  readonly totals: GlobalStatsTotals;
  readonly byMode: Readonly<Record<"casual" | "ranked", GlobalStatsModeCount>>;
  readonly legends: readonly GlobalStatsLegendsRow[];
  readonly champions: readonly GlobalStatsChampionsRow[];
  readonly deckPairs: readonly GlobalStatsDeckPairsRow[];
  readonly topDecks: readonly GlobalStatsDecksRow[];
  readonly rankedDistribution: GlobalStatsDistribution | null;
}

const SEASON_OPTION_COUNT = 12;

function monthShift(season: string, delta: number): string | null {
  const parsed = statsSeasonSchema.safeParse(season);
  if (!parsed.success) throw new RangeError("season must be YYYY-MM");
  const [yearText, monthText] = season.split("-");
  const index = Number(yearText) * 12 + (Number(monthText) - 1) + delta;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  if (year < 1 || year > 9999) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

/**
 * Opções do seletor de temporada: mês atual e os 11 anteriores (mais a
 * temporada selecionada se estiver fora da janela), da mais nova para a mais
 * velha. Determinístico e em UTC.
 */
export function recentSeasonOptions(
  currentSeason: string,
  selectedSeason: string | null = null,
  count: number = SEASON_OPTION_COUNT,
): string[] {
  if (!Number.isInteger(count) || count < 1) {
    throw new RangeError("count must be a positive integer");
  }
  const seasons = new Set<string>();
  for (let offset = 0; offset < count; offset += 1) {
    const shifted = monthShift(currentSeason, -offset);
    if (shifted !== null) seasons.add(shifted);
  }
  if (selectedSeason !== null) {
    if (monthShift(selectedSeason, 0) === null) throw new RangeError("season must be YYYY-MM");
    seasons.add(selectedSeason);
  }
  return [...seasons].sort().reverse();
}
