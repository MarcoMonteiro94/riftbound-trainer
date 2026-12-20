/**
 * Totais W-L, taxa de vitória, recortes por conta e streak atual (#1044/S3).
 * Puro: recebe registros/outcomes prontos e nunca consulta banco/relógio.
 */
import { compareMatchKeysNewestFirst } from "./order";
import type {
  StatsDeckSnapshot,
  StatsMatchKey,
  StatsMatchRecord,
  StatsMatchResult,
  StatsMode,
  StatsSeat,
} from "./types";

export interface WinLossTotals {
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
}

export interface Totals extends WinLossTotals {
  /** Fração em [0, 1]; `null` quando `games === 0` (sem divisão inválida). */
  readonly winRate: number | null;
}

export interface Streak {
  readonly kind: "win" | "loss";
  readonly length: number;
}

/** Resultado de uma partida do ponto de vista de uma conta. */
export interface AccountOutcome extends StatsMatchKey {
  readonly result: StatsMatchResult;
  readonly ownDeck: StatsDeckSnapshot;
  readonly opponentDeck: StatsDeckSnapshot;
}

export interface AccountSummary extends Totals {
  readonly byMode: Readonly<Record<StatsMode, Totals>>;
}

export interface StreakMatch extends StatsMatchKey {
  readonly result: StatsMatchResult;
}

/**
 * Taxa de vitória como fração em [0, 1]. Zero jogos devolve `null` (nunca
 * `NaN`/divisão por zero); contagens inválidas lançam `RangeError`.
 */
export function winRate(wins: number, games: number): number | null {
  if (!Number.isInteger(games) || games < 0) {
    throw new RangeError("games must be a non-negative integer");
  }
  if (!Number.isInteger(wins) || wins < 0 || wins > games) {
    throw new RangeError("wins must be an integer between 0 and games");
  }
  if (games === 0) return null;
  return wins / games;
}

/** Valida consistência de um `WinLossTotals` (`games = wins + losses`). */
export function validateTotals(totals: WinLossTotals): void {
  if (!Number.isInteger(totals.games) || totals.games < 0) {
    throw new RangeError("games must be a non-negative integer");
  }
  if (!Number.isInteger(totals.wins) || totals.wins < 0 || totals.wins > totals.games) {
    throw new RangeError("wins must be an integer between 0 and games");
  }
  if (!Number.isInteger(totals.losses) || totals.losses < 0) {
    throw new RangeError("losses must be a non-negative integer");
  }
  if (totals.wins + totals.losses !== totals.games) {
    throw new RangeError("games must equal wins + losses");
  }
}

export function emptyTotals(): Totals {
  return { games: 0, wins: 0, losses: 0, winRate: null };
}

/** Conta vitórias/derrotas de uma sequência de resultados e calcula a taxa. */
export function summarizeTotals(outcomes: Iterable<StatsMatchResult>): Totals {
  let wins = 0;
  let losses = 0;
  for (const outcome of outcomes) {
    if (outcome === "win") {
      wins += 1;
    } else if (outcome === "loss") {
      losses += 1;
    } else {
      throw new RangeError('outcome must be "win" or "loss"');
    }
  }
  const games = wins + losses;
  return { games, wins, losses, winRate: winRate(wins, games) };
}

/**
 * Perspectiva de uma conta em uma partida: resultado, deck próprio e deck do
 * oponente; `null` quando a conta não participou. Se a conta aparecer nos dois
 * assentos (entrada inválida), o assento `p1` prevalece.
 */
export function outcomeForAccount(
  record: StatsMatchRecord,
  accountId: string,
): AccountOutcome | null {
  if (typeof accountId !== "string" || accountId.trim() === "") {
    throw new RangeError("accountId is required");
  }
  let seat: StatsSeat | null = null;
  if (record.p1AccountId === accountId) seat = "p1";
  else if (record.p2AccountId === accountId) seat = "p2";
  if (seat === null) return null;
  return {
    matchId: record.matchId,
    finishedAt: record.finishedAt,
    result: record.winnerSeat === seat ? "win" : "loss",
    ownDeck: seat === "p1" ? record.p1Deck : record.p2Deck,
    opponentDeck: seat === "p1" ? record.p2Deck : record.p1Deck,
  };
}

/**
 * Resumo W-L de uma conta em todas as partidas informadas, separado por modo
 * (`casual`/`ranked`). Partidas de outras contas são ignoradas.
 */
export function summarizeAccountMatches(
  records: readonly StatsMatchRecord[],
  accountId: string,
): AccountSummary {
  const casual: StatsMatchResult[] = [];
  const ranked: StatsMatchResult[] = [];
  for (const record of records) {
    const outcome = outcomeForAccount(record, accountId);
    if (outcome === null) continue;
    if (record.mode === "casual") casual.push(outcome.result);
    else if (record.mode === "ranked") ranked.push(outcome.result);
    else throw new RangeError('mode must be "casual" or "ranked"');
  }
  const totals = summarizeTotals([...casual, ...ranked]);
  return {
    ...totals,
    byMode: {
      casual: summarizeTotals(casual),
      ranked: summarizeTotals(ranked),
    },
  };
}

/**
 * Sequência atual (vitórias ou derrotas consecutivas) olhando as partidas em
 * ordem `finished_at desc, match_id desc`. A entrada pode vir em qualquer
 * ordem; o array recebido não é mutado. Sem partidas devolve `null`.
 */
export function streak(matches: readonly StreakMatch[]): Streak | null {
  if (matches.length === 0) return null;
  const sorted = [...matches].sort(compareMatchKeysNewestFirst);
  for (const match of sorted) {
    if (match.result !== "win" && match.result !== "loss") {
      throw new RangeError('result must be "win" or "loss"');
    }
  }
  const first = sorted[0]!;
  let length = 1;
  for (let index = 1; index < sorted.length; index += 1) {
    if (sorted[index]!.result !== first.result) break;
    length += 1;
  }
  return { kind: first.result, length };
}

/** Streak atual da conta (ignora partidas de outras contas). */
export function streakForAccount(
  records: readonly StatsMatchRecord[],
  accountId: string,
): Streak | null {
  const matches: StreakMatch[] = [];
  for (const record of records) {
    const outcome = outcomeForAccount(record, accountId);
    if (outcome === null) continue;
    matches.push({
      matchId: outcome.matchId,
      finishedAt: outcome.finishedAt,
      result: outcome.result,
    });
  }
  return streak(matches);
}
