/**
 * Contratos puros das APIs do próprio usuário (#1100, #1310): parsing das
 * queries de `/api/me/stats` e `/api/me/matches`, projeções explícitas (sem
 * PII, sem mão/cartas/nome do deck do oponente) e helpers de agregação. Sem
 * React, DB ou Next; o tempo é injetável via `now` (default `Date.now()` apenas
 * quando omitido).
 *
 * Todos os textos de erro são em inglês. A autorização nunca vem da query:
 * `accountId`/`userId` são ignorados; o handler sempre usa a sessão.
 */
import { z } from "zod";
import {
  CURSOR_ERROR,
  DEFAULT_TOP_DECKS_LIMIT,
  MAX_CURSOR_TIMESTAMP,
  compareMatchKeysNewestFirst,
  compareText,
  defaultSeason,
  isValidSeason,
  outcomeForAccount,
  parseMatchCursor,
  parsePageLimit,
  periodRange,
  seasonEndMs,
  statsPeriodSchema,
  statsSeasonSchema,
  STATS_PERIOD_ERROR,
  STATS_SEASON_ERROR,
  type StatsPeriod,
  streakForAccount,
  summarizeAccountMatches,
  summarizeTotals,
  topDecksForAccount,
  type MatchCursor,
  type PeriodRange,
  type StatsDeckSource,
  type StatsEndReason,
  type StatsMatchRecord,
  type StatsMatchResult,
  type StatsMode,
  type Streak,
  type Totals,
} from "@/lib/stats";

export const ME_PLAYER_FALLBACK = "Player";
export const ME_TOP_DECKS_LIMIT = DEFAULT_TOP_DECKS_LIMIT;
export const ME_SEASON_ALL = "all";
export const ME_STATS_SEASON_ERROR = "Season must be all or use YYYY-MM (for example 2026-12).";

export const ME_MATCH_MODE_VALUES = ["all", "casual", "ranked"] as const;
export type UserMatchModeFilter = (typeof ME_MATCH_MODE_VALUES)[number];
export const ME_MATCH_MODE_ERROR = "Mode must be one of: all, casual, ranked.";
export const ME_LEGEND_ERROR = "Legend must be a non-empty value.";
export const ME_LEGEND_MAX_LENGTH = 120;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const userMatchModeSchema = z.enum(ME_MATCH_MODE_VALUES, {
  message: ME_MATCH_MODE_ERROR,
});

/** True for a canonical UUID string (path ids and cursor match ids). */
export function isMatchId(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/** Public player name with the conservative "Player" fallback. */
export function playerDisplayName(raw: string | null | undefined): string {
  const trimmed = raw?.trim() ?? "";
  return trimmed === "" ? ME_PLAYER_FALLBACK : trimmed;
}

interface ParamsReader {
  get(name: string): string | null;
}

export interface UserMatchQueryValue {
  readonly mode: UserMatchModeFilter;
  /** Janela por data só para `7d`/`30d`; `all` não limita. */
  readonly range: PeriodRange;
  /** Temporada gravada na partida (`match_history.season`), nunca derivada da data. */
  readonly season: string | null;
  readonly legend: string | null;
  readonly cursor: MatchCursor | null;
  readonly limit: number;
}

export type UserMatchQueryParse =
  | { readonly ok: true; readonly value: UserMatchQueryValue }
  | {
      readonly ok: false;
      readonly field: "mode" | "period" | "season" | "legend" | "limit" | "cursor";
      readonly error: string;
    };

/**
 * Lê a query de `GET /api/me/matches`: `mode` (default `all`), `period`
 * (`7d|30d|season|all`, default `all`), `season` (`YYYY-MM|all`; filtra pela temporada gravada na partida mesmo sem
 * `period=season`; default = temporada atual só para `period=season`), `legend` (a sua Legend, opcional), `limit` (default 20,
 * 1..100) e `cursor` opaco. Cursors válidos sintaticamente mas com `matchId`
 * fora do formato UUID ou `finishedAt` fora do intervalo representável (ano
 * 0001..9999) são rejeitados como "Invalid cursor." (a coluna é `uuid` e
 * Postgres rejeita ano >= 10000; evita erro de cast/faixa virar 500).
 */
export function parseUserMatchesQueryParams(
  params: ParamsReader,
  now: number = Date.now(),
): UserMatchQueryParse {
  const rawMode = params.get("mode");
  let mode: UserMatchModeFilter = "all";
  if (rawMode !== null) {
    const parsed = userMatchModeSchema.safeParse(rawMode);
    if (!parsed.success) {
      return {
        ok: false,
        field: "mode",
        error: parsed.error.issues[0]?.message ?? ME_MATCH_MODE_ERROR,
      };
    }
    mode = parsed.data;
  }

  const rawPeriod = params.get("period");
  let period: StatsPeriod = "all";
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

  const rawSeason = params.get("season");
  let requestedSeason: string | null = null;
  let seasonAll = false;
  if (rawSeason !== null) {
    if (rawSeason === ME_SEASON_ALL) {
      seasonAll = true;
    } else {
      const parsed = statsSeasonSchema.safeParse(rawSeason);
      if (!parsed.success) {
        return {
          ok: false,
          field: "season",
          error: parsed.error.issues[0]?.message ?? STATS_SEASON_ERROR,
        };
      }
      requestedSeason = parsed.data;
    }
  }

  let range: PeriodRange;
  let season: string | null = null;
  if (period === "7d" || period === "30d") {
    range = periodRange({ period, now });
  } else if (seasonAll) {
    range = periodRange({ period: "all", now });
  } else if (requestedSeason !== null) {
    season = requestedSeason;
    range = periodRange({ period: "all", now });
  } else if (period === "season") {
    season = defaultSeason(now);
    range = periodRange({ period: "all", now });
  } else {
    range = periodRange({ period: "all", now });
  }

  const rawLegend = params.get("legend");
  let legend: string | null = null;
  if (rawLegend !== null) {
    const trimmed = rawLegend.trim();
    if (trimmed === "" || trimmed.length > ME_LEGEND_MAX_LENGTH) {
      return { ok: false, field: "legend", error: ME_LEGEND_ERROR };
    }
    legend = trimmed;
  }

  const limit = parsePageLimit(params.get("limit"));
  if (!limit.ok) return { ok: false, field: "limit", error: limit.error };

  const cursor = parseMatchCursor(params.get("cursor"));
  if (!cursor.ok) return { ok: false, field: "cursor", error: cursor.error };
  if (
    cursor.cursor !== null &&
    (!isMatchId(cursor.cursor.matchId) ||
      !Number.isFinite(new Date(cursor.cursor.finishedAt).getTime()) ||
      cursor.cursor.finishedAt > MAX_CURSOR_TIMESTAMP)
  ) {
    return { ok: false, field: "cursor", error: CURSOR_ERROR };
  }

  return {
    ok: true,
    value: {
      mode,
      range,
      season,
      legend,
      cursor: cursor.cursor,
      limit: limit.value,
    },
  };
}

export interface UserStatsQueryValue {
  readonly mode: UserMatchModeFilter;
  /** `all` ou `YYYY-MM` resolvido (default: temporada UTC corrente). */
  readonly season: string;
  readonly currentSeason: string;
}

export type UserStatsQueryParse =
  | { readonly ok: true; readonly value: UserStatsQueryValue }
  | {
      readonly ok: false;
      readonly field: "mode" | "season";
      readonly error: string;
    };

/**
 * Lê a query de `GET /api/me/stats`: `mode` (`all|ranked|casual`, default
 * `all`) e `season` (`YYYY-MM|all`, default a temporada UTC corrente).
 */
export function parseUserStatsQueryParams(
  params: ParamsReader,
  now: number = Date.now(),
): UserStatsQueryParse {
  const rawMode = params.get("mode");
  let mode: UserMatchModeFilter = "all";
  if (rawMode !== null) {
    const parsed = userMatchModeSchema.safeParse(rawMode);
    if (!parsed.success) {
      return {
        ok: false,
        field: "mode",
        error: parsed.error.issues[0]?.message ?? ME_MATCH_MODE_ERROR,
      };
    }
    mode = parsed.data;
  }

  const currentSeason = defaultSeason(now);
  const rawSeason = params.get("season");
  let season = currentSeason;
  if (rawSeason !== null) {
    if (rawSeason === ME_SEASON_ALL) {
      season = ME_SEASON_ALL;
    } else if (isValidSeason(rawSeason)) {
      season = rawSeason;
    } else {
      return { ok: false, field: "season", error: ME_STATS_SEASON_ERROR };
    }
  }
  return { ok: true, value: { mode, season, currentSeason } };
}

export interface UserStatsRanked {
  readonly season: string;
  readonly rating: number;
  readonly peakRating: number;
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
  /** 1-based position in the season ladder; `null` without ranked games. */
  readonly rank: number | null;
}

export interface UserTopDeck {
  readonly deckSource: StatsDeckSource;
  readonly deckId: string | null;
  readonly deckName: string;
  readonly legend: string;
  readonly champion: string;
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
  readonly lowSample: boolean;
}

export interface UserLegendStats {
  readonly legend: string;
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
  /** Nome do último deck usado com essa Legend (snapshot mais recente). */
  readonly lastDeckName: string;
}

export interface UserSeasonPoint {
  readonly id: string;
  readonly season: string;
  readonly date: string;
  readonly before: number;
  readonly after: number;
  readonly result: StatsMatchResult;
  readonly yourLegend: string | null;
  readonly opponentLegend: string | null;
  readonly opponentName: string | null;
}

export interface UserSeasonPointInput {
  readonly id: string;
  readonly season: string;
  readonly date: number;
  readonly before: number;
  readonly after: number;
  readonly result: StatsMatchResult;
  readonly yourLegend: string | null;
  readonly opponentLegend: string | null;
  readonly opponentName: string | null;
}

/** Linha do ladder com a posição compartilhada (#1299): empate divide a posição. */
export interface UserRankedProfileWithPosition {
  readonly season: string;
  readonly rating: number;
  readonly peakRating: number;
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
  readonly position: number;
}

export interface UserStatsRankedSeason {
  readonly season: string;
  readonly position: number;
  readonly points: number;
  readonly peak: number;
  readonly wins: number;
  readonly losses: number;
  readonly games: number;
  /** `true` quando a temporada já encerrou (não é a corrente). */
  readonly final: boolean;
  /** Aliases mantidos para a tela You atual (#1101); a #1311 remove. */
  readonly rating: number;
  readonly peakRating: number;
  readonly rank: number;
}

export interface UserStatsPrevious {
  readonly season: string;
  readonly position: number | null;
  readonly points: number | null;
  readonly peak: number | null;
  readonly totals: Totals;
  readonly last10: readonly StatsMatchResult[];
}

export interface UserStatsResponse {
  readonly season: string;
  /** Presente só quando a temporada pedida é a corrente. */
  readonly seasonEndsAt?: string;
  readonly seasons: readonly string[];
  readonly totals: Totals;
  readonly streak: Streak | null;
  readonly last10: readonly StatsMatchResult[];
  readonly legends: readonly UserLegendStats[];
  readonly ranked: UserStatsRankedSeason | null;
  readonly points: readonly UserSeasonPoint[];
  readonly previous: UserStatsPrevious | null;
  /** Campos legados lidos por `you-view.tsx` (#1101); a #1311 remove. */
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
  readonly winRate: number | null;
  readonly byMode: {
    readonly casual: Totals;
    readonly ranked: Totals;
  };
  readonly topDecks: readonly UserTopDeck[];
}

export interface UserStatsProjectionInput {
  readonly accountId: string;
  readonly mode: UserMatchModeFilter;
  readonly season: string;
  readonly currentSeason: string;
  readonly matches: readonly StatsMatchRecord[];
  readonly ranked: UserRankedProfileWithPosition | null;
  readonly previousRanked: UserRankedProfileWithPosition | null;
  readonly previousSeason: string | null;
  readonly points: readonly UserSeasonPointInput[];
}

/**
 * Última temporada (estritamente anterior à corrente) em que a conta jogou no
 * modo pedido; `null` quando não há nenhuma. Usada para o resumo `previous`.
 */
export function resolvePreviousSeason(
  matches: readonly StatsMatchRecord[],
  accountId: string,
  mode: UserMatchModeFilter,
  currentSeason: string,
): string | null {
  let best: string | null = null;
  for (const record of matches) {
    if (record.season >= currentSeason) continue;
    if (mode !== "all" && record.mode !== mode) continue;
    if (outcomeForAccount(record, accountId) === null) continue;
    if (best === null || record.season > best) best = record.season;
  }
  return best;
}

function rankSeason(
  row: UserRankedProfileWithPosition | null,
  currentSeason: string,
): UserStatsRankedSeason | null {
  if (row === null || row.games <= 0) return null;
  return {
    season: row.season,
    position: row.position,
    points: row.rating,
    peak: row.peakRating,
    wins: row.wins,
    losses: row.losses,
    games: row.games,
    final: row.season !== currentSeason,
    rating: row.rating,
    peakRating: row.peakRating,
    rank: row.position,
  };
}

function lastTen(results: readonly StatsMatchResult[]): StatsMatchResult[] {
  return results.slice(0, 10);
}

function legendBreakdown(
  records: readonly StatsMatchRecord[],
  accountId: string,
): UserLegendStats[] {
  const sorted = [...records].sort(compareMatchKeysNewestFirst);
  const byLegend = new Map<string, { games: number; wins: number; lastDeckName: string }>();
  for (const record of sorted) {
    const outcome = outcomeForAccount(record, accountId);
    if (outcome === null) continue;
    const legend = outcome.ownDeck.legend;
    const current = byLegend.get(legend);
    if (current === undefined) {
      // Primeira aparição na ordem mais recente = último deck usado.
      byLegend.set(legend, {
        games: 1,
        wins: outcome.result === "win" ? 1 : 0,
        lastDeckName: outcome.ownDeck.name,
      });
    } else {
      current.games += 1;
      if (outcome.result === "win") current.wins += 1;
    }
  }
  return [...byLegend.entries()]
    .map(([legend, stats]) => ({
      legend,
      games: stats.games,
      wins: stats.wins,
      losses: stats.games - stats.wins,
      lastDeckName: stats.lastDeckName,
    }))
    .sort((a, b) => {
      if (a.games !== b.games) return b.games - a.games;
      if (a.wins !== b.wins) return b.wins - a.wins;
      return compareText(a.legend, b.legend);
    });
}

/** Explicit public response for `GET /api/me/stats` (never carries account ids). */
export function projectUserStats(input: UserStatsProjectionInput): UserStatsResponse {
  const outcomes = input.matches
    .map((record) => ({ record, outcome: outcomeForAccount(record, input.accountId) }))
    .filter(
      (entry): entry is { record: StatsMatchRecord; outcome: NonNullable<typeof entry.outcome> } =>
        entry.outcome !== null,
    );
  const filtered = outcomes
    .filter(({ record }) => input.season === ME_SEASON_ALL || record.season === input.season)
    .filter(({ record }) => input.mode === "all" || record.mode === input.mode)
    .sort((a, b) => compareMatchKeysNewestFirst(a.record, b.record));

  const totals = summarizeTotals(filtered.map(({ outcome }) => outcome.result));
  const last10 = lastTen(filtered.map(({ outcome }) => outcome.result));
  const currentStreak = streakForAccount(
    filtered.map(({ record }) => record),
    input.accountId,
  );
  const legends = legendBreakdown(
    filtered.map(({ record }) => record),
    input.accountId,
  );

  const seasonSet = new Set<string>();
  for (const record of input.matches) seasonSet.add(record.season);
  seasonSet.add(input.currentSeason);
  const seasons = [...seasonSet].sort().reverse();

  const ranked = rankSeason(input.ranked, input.currentSeason);

  const points: UserSeasonPoint[] =
    input.mode === "casual"
      ? []
      : [...input.points]
          .filter((point) => input.season === ME_SEASON_ALL || point.season === input.season)
          .sort((a, b) => a.date - b.date || compareText(a.id, b.id))
          .map((point) => ({
            id: point.id,
            season: point.season,
            date: new Date(point.date).toISOString(),
            before: point.before,
            after: point.after,
            result: point.result,
            yourLegend: point.yourLegend,
            opponentLegend: point.opponentLegend,
            opponentName: point.opponentName,
          }));

  let previous: UserStatsPrevious | null = null;
  if (input.season === input.currentSeason && totals.games === 0 && input.previousSeason !== null) {
    const previousRecords = outcomes
      .filter(
        ({ record }) =>
          record.season === input.previousSeason &&
          (input.mode === "all" || record.mode === input.mode),
      )
      .map(({ record }) => record)
      .sort(compareMatchKeysNewestFirst);
    const previousResults = previousRecords.map((record) => {
      const outcome = outcomeForAccount(record, input.accountId);
      if (outcome === null) throw new Error("Previous season record does not include the account");
      return outcome.result;
    });
    const previousRanked = rankSeason(input.previousRanked, input.currentSeason);
    previous = {
      season: input.previousSeason,
      position: previousRanked?.position ?? null,
      points: previousRanked?.points ?? null,
      peak: previousRanked?.peak ?? null,
      totals: summarizeTotals(previousResults),
      last10: lastTen(previousResults),
    };
  }

  const allTime = summarizeAccountMatches(input.matches, input.accountId);
  const topDecks = topDecksForAccount(input.matches, input.accountId, ME_TOP_DECKS_LIMIT);

  const response: UserStatsResponse = {
    season: input.season,
    seasons,
    totals,
    streak: currentStreak,
    last10,
    legends,
    ranked,
    points,
    previous,
    games: allTime.games,
    wins: allTime.wins,
    losses: allTime.losses,
    winRate: allTime.winRate,
    byMode: {
      casual: allTime.byMode.casual,
      ranked: allTime.byMode.ranked,
    },
    topDecks: topDecks.map((deck) => ({
      deckSource: deck.source,
      deckId: deck.deckId,
      deckName: deck.name,
      legend: deck.legend,
      champion: deck.champion,
      games: deck.games,
      wins: deck.wins,
      losses: deck.losses,
      lowSample: deck.lowSample,
    })),
  };
  if (input.season === input.currentSeason) {
    return { ...response, seasonEndsAt: new Date(seasonEndMs(input.currentSeason)).toISOString() };
  }
  return response;
}

export interface PlayerSummary {
  readonly displayName: string;
  readonly legend: string;
}

export interface DeckSummarySnapshot {
  readonly name: string;
  readonly legend: string;
  readonly champion: string;
}

export interface OwnDeckSummary extends DeckSummarySnapshot {
  readonly source: StatsDeckSource;
}

/** Resumo do deck do oponente sem nome nem cartas (#1310). */
export interface OpponentDeckSummary {
  readonly legend: string;
  readonly champion: string;
}

export interface UserMatchScore {
  readonly you: number;
  readonly opponent: number;
}

export interface UserMatchItem {
  readonly matchId: string;
  readonly mode: StatsMode;
  readonly result: StatsMatchResult;
  readonly opponent: PlayerSummary | null;
  readonly yourDeck: OwnDeckSummary;
  readonly opponentDeck: OpponentDeckSummary;
  readonly durationMs: number;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly reason: StatsEndReason;
  readonly ratingDelta: number | null;
  readonly season: string;
  readonly score: UserMatchScore | null;
  readonly turns: number | null;
}

export interface RankedRatingSnapshot {
  readonly p1RatingBefore: number;
  readonly p1RatingAfter: number;
  readonly p2RatingBefore: number;
  readonly p2RatingAfter: number;
}

export interface RatingPair {
  readonly before: number;
  readonly after: number;
}

export interface UserMatchRatings {
  readonly you: RatingPair;
  readonly opponent: RatingPair;
}

export interface UserMatchBattlefields {
  readonly you: string | null;
  readonly opponent: string | null;
}

export interface UserMatchDetails {
  readonly firstPlayer: "you" | "opponent";
  readonly battlefields: UserMatchBattlefields;
  /** Nomes canônicos das cartas da sua mão inicial (identificador do catálogo). */
  readonly openingHand: readonly string[];
  readonly mulliganCount: number;
  readonly points: RatingPair | null;
  readonly deckExists: boolean;
}

export interface UserMatchDetail extends UserMatchItem {
  readonly ratings: UserMatchRatings | null;
  readonly details: UserMatchDetails | null;
}

export interface UserMatchProjectionInput {
  readonly record: StatsMatchRecord;
  readonly accountId: string;
  /** `null`/`undefined` quando o perfil do oponente não existe (conta apagada). */
  readonly opponentDisplayName: string | null | undefined;
  readonly rankedRatings?: RankedRatingSnapshot | null;
  readonly turns?: number | null;
  readonly p1Score?: number | null;
  readonly p2Score?: number | null;
  readonly detailsRecorded?: boolean;
}

export interface UserMatchDetailProjectionInput extends UserMatchProjectionInput {
  readonly firstPlayer?: "p1" | "p2" | null;
  readonly p1Battlefield?: string | null;
  readonly p2Battlefield?: string | null;
  readonly p1OpeningHand?: readonly string[] | null;
  readonly p2OpeningHand?: readonly string[] | null;
  readonly p1MulliganReturned?: readonly string[] | null;
  readonly p2MulliganReturned?: readonly string[] | null;
  /** Existência do deck salvo no catálogo; ignorado em starter/custom. */
  readonly savedDeckExists?: boolean | null;
}

export interface UserMatchesPage {
  readonly items: readonly UserMatchItem[];
  readonly nextCursor: string | null;
}

function seatFor(record: StatsMatchRecord, accountId: string): "p1" | "p2" | null {
  if (record.p1AccountId === accountId) return "p1";
  if (record.p2AccountId === accountId) return "p2";
  return null;
}

function ratingDeltaFor(
  record: StatsMatchRecord,
  seat: "p1" | "p2",
  rankings: RankedRatingSnapshot | null | undefined,
): number | null {
  if (record.mode !== "ranked" || rankings == null) return null;
  const before = seat === "p1" ? rankings.p1RatingBefore : rankings.p2RatingBefore;
  const after = seat === "p1" ? rankings.p1RatingAfter : rankings.p2RatingAfter;
  return after - before;
}

/**
 * Projeta uma linha de histórico na perspectiva da conta: resultado, deck
 * próprio (resumo + source), deck do oponente só com Legend/campeão, oponente
 * só com display name/Legend (ou `null` quando a conta foi apagada), delta de
 * rating quando ranked e placar/turnos quando registrados. Devolve `null` se a
 * conta não participou.
 */
export function projectUserMatchItem(input: UserMatchProjectionInput): UserMatchItem | null {
  const outcome = outcomeForAccount(input.record, input.accountId);
  if (outcome === null) return null;
  const seat = seatFor(input.record, input.accountId);
  if (seat === null) return null;

  const detailsRecorded = input.detailsRecorded === true;
  const score: UserMatchScore | null =
    detailsRecorded && input.p1Score != null && input.p2Score != null
      ? seat === "p1"
        ? { you: input.p1Score, opponent: input.p2Score }
        : { you: input.p2Score, opponent: input.p1Score }
      : null;
  const turns = detailsRecorded && input.turns != null ? input.turns : null;

  const opponent: PlayerSummary | null =
    input.opponentDisplayName === null || input.opponentDisplayName === undefined
      ? null
      : {
          displayName: playerDisplayName(input.opponentDisplayName),
          legend: outcome.opponentDeck.legend,
        };

  return {
    matchId: input.record.matchId,
    mode: input.record.mode,
    result: outcome.result,
    opponent,
    yourDeck: {
      name: outcome.ownDeck.name,
      legend: outcome.ownDeck.legend,
      champion: outcome.ownDeck.champion,
      source: outcome.ownDeck.source,
    },
    opponentDeck: {
      legend: outcome.opponentDeck.legend,
      champion: outcome.opponentDeck.champion,
    },
    durationMs: input.record.durationMs,
    startedAt: new Date(input.record.startedAt).toISOString(),
    finishedAt: new Date(input.record.finishedAt).toISOString(),
    reason: input.record.endReason,
    ratingDelta: ratingDeltaFor(input.record, seat, input.rankedRatings),
    season: input.record.season,
    score,
    turns,
  };
}

function battlefieldsFor(
  seat: "p1" | "p2",
  p1: string | null,
  p2: string | null,
): UserMatchBattlefields {
  const own = seat === "p1" ? p1 : p2;
  const opponent = seat === "p1" ? p2 : p1;
  const clean = (name: string | null): string | null =>
    name !== null && name.trim() !== "" ? name : null;
  return { you: clean(own), opponent: clean(opponent) };
}

/**
 * Detalhe participante-only: item + ratings before/after (ranked) e `details`
 * (quem começou, battlefields, sua mão inicial, mulligan, pontos e se o deck
 * salvo ainda existe). `details: null` em partidas antigas sem
 * `details_recorded_at`.
 */
export function projectUserMatchDetail(
  input: UserMatchDetailProjectionInput,
): UserMatchDetail | null {
  const item = projectUserMatchItem(input);
  if (item === null) return null;
  const seat = seatFor(input.record, input.accountId);
  if (seat === null) return null;

  let ratings: UserMatchRatings | null = null;
  if (input.record.mode === "ranked" && input.rankedRatings != null) {
    const rankings = input.rankedRatings;
    const you =
      seat === "p1"
        ? { before: rankings.p1RatingBefore, after: rankings.p1RatingAfter }
        : { before: rankings.p2RatingBefore, after: rankings.p2RatingAfter };
    const opponent =
      seat === "p1"
        ? { before: rankings.p2RatingBefore, after: rankings.p2RatingAfter }
        : { before: rankings.p1RatingBefore, after: rankings.p1RatingAfter };
    ratings = { you, opponent };
  }

  let details: UserMatchDetails | null = null;
  if (
    input.detailsRecorded === true &&
    (input.firstPlayer === "p1" || input.firstPlayer === "p2")
  ) {
    const ownOpeningHand =
      seat === "p1" ? (input.p1OpeningHand ?? null) : (input.p2OpeningHand ?? null);
    const ownMulligan =
      seat === "p1" ? (input.p1MulliganReturned ?? null) : (input.p2MulliganReturned ?? null);
    const ownedDeck = item.yourDeck;
    details = {
      firstPlayer: input.firstPlayer === seat ? "you" : "opponent",
      battlefields: battlefieldsFor(seat, input.p1Battlefield ?? null, input.p2Battlefield ?? null),
      openingHand: ownOpeningHand === null ? [] : [...ownOpeningHand],
      mulliganCount: ownMulligan === null ? 0 : ownMulligan.length,
      points: ratings === null ? null : { before: ratings.you.before, after: ratings.you.after },
      deckExists: ownedDeck.source === "saved" ? input.savedDeckExists === true : true,
    };
  }

  return { ...item, ratings, details };
}
