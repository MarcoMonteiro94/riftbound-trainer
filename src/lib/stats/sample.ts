/**
 * Amostra mínima e avisos de estatísticas (#1044/S3).
 *
 * Regras transversais do plano (#1044, seção 2):
 * - win rates globais (legendas/campeões/top decks/meta) só aparecem com
 *   n >= 20; abaixo disso `winRate` é `null` e o rótulo é
 *   "Not enough games yet".
 * - recortes por deck/matchup marcam "Low sample" quando n < 5 (o número de
 *   jogos e o W-L continuam visíveis).
 * - matchup (fase 2) usa n >= 50; distribuição de rating considera n >= 1.
 */
import { validateTotals, winRate, type WinLossTotals } from "./totals";

export const STATS_MIN_GLOBAL_SAMPLE = 20;
export const STATS_LOW_SAMPLE_THRESHOLD = 5;
export const STATS_MIN_MATCHUP_SAMPLE = 50;
export const STATS_MIN_DISTRIBUTION_GAMES = 1;

export const STATS_THRESHOLDS = Object.freeze({
  globalWinRate: STATS_MIN_GLOBAL_SAMPLE,
  lowSample: STATS_LOW_SAMPLE_THRESHOLD,
  matchup: STATS_MIN_MATCHUP_SAMPLE,
  distribution: STATS_MIN_DISTRIBUTION_GAMES,
});

export const NOT_ENOUGH_GAMES_LABEL = "Not enough games yet";
export const LOW_SAMPLE_LABEL = "Low sample";

export interface SampleTotals extends WinLossTotals {
  /** `null` abaixo de n >= 20 (ou sem jogos); acima, fração em [0, 1]. */
  readonly winRate: number | null;
  /** `true` quando n < 5 ("Low sample"); W-L continua disponível. */
  readonly lowSample: boolean;
}

function assertGames(games: number): void {
  if (!Number.isInteger(games) || games < 0) {
    throw new RangeError("games must be a non-negative integer");
  }
}

export function hasGlobalWinRateSample(games: number): boolean {
  assertGames(games);
  return games >= STATS_MIN_GLOBAL_SAMPLE;
}

export function isLowSample(games: number): boolean {
  assertGames(games);
  return games < STATS_LOW_SAMPLE_THRESHOLD;
}

/**
 * Win rate com amostra mínima global: `null` quando `games < 20` (ou 0);
 * contagens inválidas continuam lançando `RangeError`.
 */
export function globalWinRate(wins: number, games: number): number | null {
  const rate = winRate(wins, games);
  if (games < STATS_MIN_GLOBAL_SAMPLE) return null;
  return rate;
}

/** Aplica os dois limiares a um total W-L pronto para uma linha global. */
export function withSampleThresholds(totals: WinLossTotals): SampleTotals {
  validateTotals(totals);
  return {
    games: totals.games,
    wins: totals.wins,
    losses: totals.losses,
    winRate: globalWinRate(totals.wins, totals.games),
    lowSample: isLowSample(totals.games),
  };
}

/** Aviso de amostra para win rates globais (ou `null` quando já mostrável). */
export function sampleNotice(games: number): string | null {
  assertGames(games);
  return games < STATS_MIN_GLOBAL_SAMPLE ? NOT_ENOUGH_GAMES_LABEL : null;
}

/** Aviso "Low sample" para recortes com n < 5 (ou `null` caso contrário). */
export function lowSampleNotice(games: number): string | null {
  assertGames(games);
  return games < STATS_LOW_SAMPLE_THRESHOLD ? LOW_SAMPLE_LABEL : null;
}
