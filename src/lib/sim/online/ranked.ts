/**
 * Ranked (F8, #1008): modelo Elo/MMR puro e temporada mensal UTC.
 *
 * Decisões conservadoras:
 * - rating inicial 1500 (#1178), mínimo 100; vitória vale 1 e derrota 0; o engine
 *   não tem empate hoje (o placar 0.5 continua representável em `ratingAfter`).
 * - K = 32 nas primeiras 10 partidas da temporada e K = 16 depois. O K menor é
 *   só ajuste de convergência: o rank visível vem das faixas de `ranks.ts` e não
 *   existe mais selo "Provisional" (#1178).
 * - média esperada padrão Elo: E = 1 / (1 + 10^((Rb - Ra) / 400)).
 * - arredondamento para o inteiro mais próximo (`Math.round`) e piso em
 *   `MIN_RATING`; cada jogador usa o próprio K (não é soma zero entre Ks
 *   diferentes).
 * - temporada = mês UTC (`YYYY-MM`); cada temporada tem sua própria linha de
 *   perfil (reset para 1500 ao virar o mês), preservando as anteriores.
 * - sem carryover de rating entre temporadas.
 */

import type { GameEndReason, Seat } from "@/lib/sim/engine";
import type { RankedProfileView, RankedResultView } from "./protocol";

export const BASE_RATING = 1500;
export const MIN_RATING = 100;
export const MAX_RATING = 1_000_000;
export const PROVISIONAL_GAMES = 10;
export const K_PROVISIONAL = 32;
export const K_ESTABLISHED = 16;

export const SEASON_PATTERN = /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/;

export interface RankedProfile {
  readonly accountId: string;
  readonly season: string;
  readonly rating: number;
  readonly peakRating: number;
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
}

export interface RankedMatchRecord {
  readonly matchId: string;
  readonly season: string;
  readonly accountP1: string;
  readonly accountP2: string;
  readonly winnerSeat: Seat;
  readonly winnerAccountId: string;
  readonly reason: GameEndReason;
  readonly p1RatingBefore: number;
  readonly p1RatingAfter: number;
  readonly p2RatingBefore: number;
  readonly p2RatingAfter: number;
  readonly createdAt: number;
}

export interface RankedMatchInput {
  /** Unique match id: applying the same match twice is a no-op (idempotency). */
  readonly matchId: string;
  readonly accountP1: string;
  readonly accountP2: string;
  readonly winnerSeat: Seat;
  readonly reason: GameEndReason;
  /** Server clock in ms; determines the UTC-month season. */
  readonly now: number;
}

export interface RankedMatchResult {
  /** False when this match id had already been applied. */
  readonly applied: boolean;
  readonly match: RankedMatchRecord;
  readonly p1: RankedProfile;
  readonly p2: RankedProfile;
}

export interface RankedProfileLookup {
  getRankedProfile(accountId: string, season: string): Promise<RankedProfile | null>;
  recordRankedMatch(input: RankedMatchInput): Promise<RankedMatchResult>;
  listRankedLeaderboard(season: string, limit?: number): Promise<RankedProfile[]>;
  listRankedMatches(filter?: RankedMatchFilter): Promise<RankedMatchRecord[]>;
}

export interface RankedMatchFilter {
  readonly season?: string;
  readonly accountId?: string;
  readonly limit?: number;
}

/** UTC month (`YYYY-MM`) for a server timestamp in ms. */
export function seasonFor(timestampMs: number): string {
  if (!Number.isFinite(timestampMs)) throw new RangeError("Season timestamp must be finite");
  return new Date(timestampMs).toISOString().slice(0, 7);
}

/** Standard Elo expected score of `rating` against `opponentRating`. */
export function expectedScore(rating: number, opponentRating: number): number {
  return 1 / (1 + 10 ** ((opponentRating - rating) / 400));
}

/** K factor: 32 for the first 10 games of the season, 16 afterwards. */
export function kFactorFor(gamesPlayed: number): number {
  return gamesPlayed < PROVISIONAL_GAMES ? K_PROVISIONAL : K_ESTABLISHED;
}

/** New rating for one player after a match result (`score` in [0, 1]). */
export function ratingAfter(input: {
  readonly rating: number;
  readonly opponentRating: number;
  readonly score: number;
  readonly gamesPlayed: number;
}): number {
  const delta =
    kFactorFor(input.gamesPlayed) *
    (input.score - expectedScore(input.rating, input.opponentRating));
  return Math.min(MAX_RATING, Math.max(MIN_RATING, Math.round(input.rating + delta)));
}

/** A fresh season profile: base rating, no games, peak equals the base rating. */
export function freshRankedProfile(accountId: string, season: string): RankedProfile {
  return {
    accountId,
    season,
    rating: BASE_RATING,
    peakRating: BASE_RATING,
    games: 0,
    wins: 0,
    losses: 0,
  };
}

/** Applies one win/loss to two same-season profiles (pure; no mutation). */
export function applyRankedOutcome(
  p1: RankedProfile,
  p2: RankedProfile,
  winnerSeat: Seat,
): { readonly p1: RankedProfile; readonly p2: RankedProfile } {
  const p1Score = winnerSeat === "p1" ? 1 : 0;
  const p2Score = winnerSeat === "p2" ? 1 : 0;
  const p1Rating = ratingAfter({
    rating: p1.rating,
    opponentRating: p2.rating,
    score: p1Score,
    gamesPlayed: p1.games,
  });
  const p2Rating = ratingAfter({
    rating: p2.rating,
    opponentRating: p1.rating,
    score: p2Score,
    gamesPlayed: p2.games,
  });
  return {
    p1: {
      ...p1,
      rating: p1Rating,
      peakRating: Math.max(p1.peakRating, p1Rating),
      games: p1.games + 1,
      wins: p1.wins + (winnerSeat === "p1" ? 1 : 0),
      losses: p1.losses + (winnerSeat === "p1" ? 0 : 1),
    },
    p2: {
      ...p2,
      rating: p2Rating,
      peakRating: Math.max(p2.peakRating, p2Rating),
      games: p2.games + 1,
      wins: p2.wins + (winnerSeat === "p2" ? 1 : 0),
      losses: p2.losses + (winnerSeat === "p2" ? 0 : 1),
    },
  };
}

/** Public own-profile view sent to the player (never includes the account id). */
export function rankedProfileView(profile: RankedProfile): RankedProfileView {
  return {
    season: profile.season,
    rating: profile.rating,
    peakRating: profile.peakRating,
    games: profile.games,
    wins: profile.wins,
    losses: profile.losses,
  };
}

/** Own rating change for one finished match, derived from the applied match record. */
export function rankedResultForSeat(
  match: RankedMatchRecord,
  profiles: { readonly p1: RankedProfile; readonly p2: RankedProfile },
  seat: Seat,
): RankedResultView {
  const profile = seat === "p1" ? profiles.p1 : profiles.p2;
  const previousRating = seat === "p1" ? match.p1RatingBefore : match.p2RatingBefore;
  return {
    matchId: match.matchId,
    season: match.season,
    previousRating,
    profile: rankedProfileView(profile),
  };
}

/** Deterministic leaderboard order: rating desc, games desc, then account id asc. */
export function compareRankedProfiles(a: RankedProfile, b: RankedProfile): number {
  if (a.rating !== b.rating) return b.rating - a.rating;
  if (a.games !== b.games) return b.games - a.games;
  return a.accountId < b.accountId ? -1 : a.accountId > b.accountId ? 1 : 0;
}

/** Validates an account id coming from the identity verifier (never from a client body). */
export function isValidAccountId(accountId: string): boolean {
  return /^[A-Za-z0-9_-]{1,128}$/.test(accountId);
}
