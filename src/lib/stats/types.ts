/**
 * Contratos puros das estatísticas globais e do usuário (#1044/S3).
 *
 * Os tipos são estruturais e compatíveis com `MatchHistoryRecord`/`DeckMeta`
 * de `src/lib/sim/online/history.ts`; este módulo não importa repositórios,
 * banco, React ou rede. O tempo é injetável via `now` (default `Date.now()`
 * apenas quando omitido, como no leaderboard).
 */
export type StatsMode = "casual" | "ranked";
export type StatsDeckSource = "starter" | "saved" | "custom";
export type StatsMatchResult = "win" | "loss";
export type StatsEndReason = "concede" | "victory";
export type StatsSeat = "p1" | "p2";

/** Snapshot público do deck no momento da partida (sobrevive a rename/delete). */
export interface StatsDeckSnapshot {
  readonly source: StatsDeckSource;
  readonly deckId: string | null;
  readonly name: string;
  readonly legend: string;
  readonly champion: string;
}

/** Chave de ordenação/paginação keyset do histórico. */
export interface StatsMatchKey {
  readonly matchId: string;
  readonly finishedAt: number;
}

/** Linha de histórico já persistida, suficiente para as métricas puras. */
export interface StatsMatchRecord extends StatsMatchKey {
  readonly mode: StatsMode;
  readonly season: string;
  readonly startedAt: number;
  readonly durationMs: number;
  readonly endReason: StatsEndReason;
  readonly winnerSeat: StatsSeat;
  readonly p1AccountId: string | null;
  readonly p2AccountId: string | null;
  readonly winnerAccountId: string | null;
  readonly p1Deck: StatsDeckSnapshot;
  readonly p2Deck: StatsDeckSnapshot;
}
