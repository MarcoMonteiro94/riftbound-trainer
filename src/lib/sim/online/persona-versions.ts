/**
 * Registros das personas que o store persiste (#1318): o histórico de versões
 * (pesos, deck, data, motivo e a versão anterior) e as contas baratas que o
 * servidor faz entre partidas. O catálogo e as regras vivem em
 * `src/server/online/personas/`.
 */

/** Uma versão gravada. A versão 0 (catálogo) nunca é gravada. */
export interface PersonaVersionRecord {
  readonly personaId: string;
  /** Sequência por persona, a partir de 1; a maior é a versão atual. */
  readonly version: number;
  /** Pesos do planejador (`PersonaWeights`), por nome. */
  readonly weights: Readonly<Record<string, number>>;
  /** Id em `TOURNAMENT_DECKS`. */
  readonly deckId: string;
  readonly reason: string;
  /** Versão que valia antes desta (0 = catálogo). */
  readonly previousVersion: number;
  readonly createdAt: number;
}

/** Uma partida terminada de uma persona, do ponto de vista dela. */
export interface PersonaMatchSample {
  /** Nome da Legend (`DeckMeta.legend`) com que ela jogou. */
  readonly legend: string;
  readonly won: boolean;
  readonly finishedAt: number;
}

/** Vitórias de uma Legend nas partidas da temporada (espelhos ficam fora). */
export interface LegendResult {
  readonly legend: string;
  readonly games: number;
  readonly wins: number;
}
