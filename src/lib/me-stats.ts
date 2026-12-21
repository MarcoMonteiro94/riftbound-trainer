/**
 * Contratos puros das APIs do próprio usuário (S6, #1100): parsing da query
 * string de `/api/me/matches`, projeções explícitas (sem PII, sem listas de
 * cartas/log/intents) e helpers de apresentação. Sem React, DB ou Next; o
 * tempo é injetável via `now` (default `Date.now()` apenas quando omitido).
 *
 * Todos os textos de erro são em inglês. A autorização nunca vem da query:
 * `accountId`/`userId` são ignorados; o handler sempre usa a sessão.
 */
import { z } from "zod";
import {
  CURSOR_ERROR,
  DEFAULT_TOP_DECKS_LIMIT,
  MAX_CURSOR_TIMESTAMP,
  outcomeForAccount,
  parseMatchCursor,
  parsePageLimit,
  parsePeriodQueryParams,
  type DeckUsage,
  type MatchCursor,
  type PeriodRange,
  type StatsDeckSnapshot,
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

export const ME_MATCH_MODE_VALUES = ["all", "casual", "ranked"] as const;
export type UserMatchModeFilter = (typeof ME_MATCH_MODE_VALUES)[number];
export const ME_MATCH_MODE_ERROR = "Mode must be one of: all, casual, ranked.";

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

export interface UserMatchQueryValue {
  readonly mode: UserMatchModeFilter;
  readonly range: PeriodRange;
  readonly cursor: MatchCursor | null;
  readonly limit: number;
}

export type UserMatchQueryParse =
  | { readonly ok: true; readonly value: UserMatchQueryValue }
  | {
      readonly ok: false;
      readonly field: "mode" | "period" | "season" | "limit" | "cursor";
      readonly error: string;
    };

interface ParamsReader {
  get(name: string): string | null;
}

/**
 * Lê a query de `GET /api/me/matches`: `mode` (default `all`), `period`/`season`
 * (contrato de `parsePeriodQueryParams`; default `all`), `limit` (default 20,
 * 1..100) e `cursor` opaco. Cursors válidos sintaticamente mas com `matchId`
 * fora do formato UUID ou `finishedAt` fora do intervalo representável
 * (ano 0001..9999) são rejeitados como "Invalid cursor." (a coluna é `uuid` e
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

  const period = parsePeriodQueryParams(params, now);
  if (!period.ok) return { ok: false, field: period.field, error: period.error };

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
      range: period.value,
      cursor: cursor.cursor,
      limit: limit.value,
    },
  };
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
  readonly provisional: boolean;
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

export interface UserStatsResponse {
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
  readonly winRate: number | null;
  readonly streak: Streak | null;
  readonly byMode: {
    readonly casual: Totals;
    readonly ranked: Totals;
  };
  readonly ranked: UserStatsRanked | null;
  readonly topDecks: readonly UserTopDeck[];
}

export interface UserStatsProjectionInput {
  readonly summary: Totals & {
    readonly byMode: Readonly<Record<StatsMode, Totals>>;
  };
  readonly streak: Streak | null;
  readonly topDecks: readonly DeckUsage[];
  readonly ranked: UserStatsRanked | null;
}

/** Explicit public response for `GET /api/me/stats` (never carries account ids). */
export function projectUserStats(input: UserStatsProjectionInput): UserStatsResponse {
  return {
    games: input.summary.games,
    wins: input.summary.wins,
    losses: input.summary.losses,
    winRate: input.summary.winRate,
    streak: input.streak,
    byMode: {
      casual: input.summary.byMode.casual,
      ranked: input.summary.byMode.ranked,
    },
    ranked: input.ranked,
    topDecks: input.topDecks.map((deck) => ({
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
}

export interface PlayerSummary {
  readonly displayName: string;
}

export interface DeckSummarySnapshot {
  readonly name: string;
  readonly legend: string;
  readonly champion: string;
}

export interface OwnDeckSummary extends DeckSummarySnapshot {
  readonly source: StatsDeckSource;
}

export interface UserMatchItem {
  readonly matchId: string;
  readonly mode: StatsMode;
  readonly result: StatsMatchResult;
  readonly opponent: PlayerSummary;
  readonly yourDeck: OwnDeckSummary;
  readonly opponentDeck: DeckSummarySnapshot;
  readonly durationMs: number;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly reason: StatsEndReason;
  readonly ratingDelta: number | null;
  readonly season: string;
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

export interface UserMatchDetail extends UserMatchItem {
  readonly ratings: UserMatchRatings | null;
}

export interface UserMatchProjectionInput {
  readonly record: StatsMatchRecord;
  readonly accountId: string;
  readonly opponentDisplayName: string | null | undefined;
  readonly rankedRatings?: RankedRatingSnapshot | null;
}

export interface UserMatchesPage {
  readonly items: readonly UserMatchItem[];
  readonly nextCursor: string | null;
}

function deckSummary(deck: StatsDeckSnapshot): DeckSummarySnapshot {
  return { name: deck.name, legend: deck.legend, champion: deck.champion };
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

function seatFor(record: StatsMatchRecord, accountId: string): "p1" | "p2" | null {
  if (record.p1AccountId === accountId) return "p1";
  if (record.p2AccountId === accountId) return "p2";
  return null;
}

/**
 * Projeta uma linha de histórico na perspectiva da conta: resultado, deck
 * próprio/oponente apenas como resumo (sem lista de cartas, fonte do oponente
 * ou id do deck alheio), display name do oponente com fallback "Player" e
 * delta de rating quando ranked. Devolve `null` se a conta não participou.
 */
export function projectUserMatchItem(input: UserMatchProjectionInput): UserMatchItem | null {
  const outcome = outcomeForAccount(input.record, input.accountId);
  if (outcome === null) return null;
  const seat = seatFor(input.record, input.accountId);
  if (seat === null) return null;
  return {
    matchId: input.record.matchId,
    mode: input.record.mode,
    result: outcome.result,
    opponent: { displayName: playerDisplayName(input.opponentDisplayName) },
    yourDeck: {
      ...deckSummary(outcome.ownDeck),
      source: outcome.ownDeck.source,
    },
    opponentDeck: deckSummary(outcome.opponentDeck),
    durationMs: input.record.durationMs,
    startedAt: new Date(input.record.startedAt).toISOString(),
    finishedAt: new Date(input.record.finishedAt).toISOString(),
    reason: input.record.endReason,
    ratingDelta: ratingDeltaFor(input.record, seat, input.rankedRatings),
    season: input.record.season,
  };
}

/** Detalhe participante-only: mesmos campos + ratings before/after de ambos. */
export function projectUserMatchDetail(input: UserMatchProjectionInput): UserMatchDetail | null {
  const item = projectUserMatchItem(input);
  if (item === null) return null;
  const seat = seatFor(input.record, input.accountId);
  if (seat === null || input.record.mode !== "ranked" || input.rankedRatings == null) {
    return { ...item, ratings: null };
  }
  const rankings = input.rankedRatings;
  const you =
    seat === "p1"
      ? { before: rankings.p1RatingBefore, after: rankings.p1RatingAfter }
      : { before: rankings.p2RatingBefore, after: rankings.p2RatingAfter };
  const opponent =
    seat === "p1"
      ? { before: rankings.p2RatingBefore, after: rankings.p2RatingAfter }
      : { before: rankings.p1RatingBefore, after: rankings.p1RatingAfter };
  return { ...item, ratings: { you, opponent } };
}
