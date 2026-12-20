/**
 * Ordenação determinística das estatísticas (#1044/S3). Comparações de texto
 * usam ordem de code units (estável entre locales), nunca `localeCompare`.
 */
import type { StatsMatchKey } from "./types";

/** Ordem lexicográfica por code units, determinística em qualquer locale. */
export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Ordem canônica do histórico: `finished_at desc`, `match_id desc` (o mesmo
 * desempate do índice/consulta keyset). Empatou no timestamp, o `matchId`
 * maior vem primeiro.
 */
export function compareMatchKeysNewestFirst(a: StatsMatchKey, b: StatsMatchKey): number {
  if (a.finishedAt !== b.finishedAt) return b.finishedAt - a.finishedAt;
  return compareText(b.matchId, a.matchId);
}

/** Cópia ordenada (mais recente primeiro) sem mutar o array recebido. */
export function sortMatchesNewestFirst<T extends StatsMatchKey>(rows: readonly T[]): T[] {
  return [...rows].sort(compareMatchKeysNewestFirst);
}
