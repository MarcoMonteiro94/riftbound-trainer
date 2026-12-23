/**
 * Troca de deck das personas (#1318): decidida pelos próprios resultados e
 * pelo que está ganhando nas Estatísticas, só entre os decks de torneio cuja
 * Legend combina com o estilo, e nunca no meio de uma partida (o servidor
 * chama isto antes de começar a próxima).
 *
 * A vontade de trocar cresce com a sequência ruim e com um deck melhor nas
 * Estatísticas, e a fidelidade da persona (`loyalty`) a reduz. O sorteio é
 * determinístico por persona + última partida: perguntar duas vezes sem
 * partida nova dá a mesma resposta.
 *
 * Puro: os números entram como argumento.
 */

import type { LegendResult, PersonaMatchSample } from "@/lib/sim/online";
import { findTournamentDeck, type TournamentDeck } from "@/lib/sim/cards";
import type { Persona } from "./catalog";
import { scatteredDraw } from "./hash";
import { compatibleDecks } from "./style";

/** Partidas seguidas com o deck atual antes de julgá-lo (evita vaivém). */
export const DECK_SWITCH_MIN_GAMES = 12;
/** Janela dos próprios resultados. */
export const DECK_SWITCH_RECENT_GAMES = 20;
/** Amostra mínima de uma Legend nas Estatísticas para ela contar. */
export const DECK_SWITCH_META_MIN_GAMES = 20;
/** Quanto a Legend candidata precisa ganhar a mais que a atual. */
export const DECK_SWITCH_META_MARGIN = 0.05;
/** Partidas lidas para prática e resultados próprios. */
export const PERSONA_HISTORY_LIMIT = 200;

export interface DeckRecord {
  /** Partidas já jogadas com a Legend (prática). */
  readonly games: number;
  /** Partidas seguidas, contando da mais nova, com essa Legend. */
  readonly streak: number;
  /** Resultado nas últimas `DECK_SWITCH_RECENT_GAMES` dessa sequência. */
  readonly recentGames: number;
  readonly recentWins: number;
}

/** Resume o histórico (mais novo primeiro) para uma Legend. */
export function summarizeDeckRecord(
  samples: readonly PersonaMatchSample[],
  legend: string,
): DeckRecord {
  let streak = 0;
  while (streak < samples.length && samples[streak]!.legend === legend) streak += 1;
  const recent = samples.slice(0, Math.min(streak, DECK_SWITCH_RECENT_GAMES));
  return {
    games: samples.filter((sample) => sample.legend === legend).length,
    streak,
    recentGames: recent.length,
    recentWins: recent.filter((sample) => sample.won).length,
  };
}

export interface DeckSwitchInput {
  readonly persona: Persona;
  readonly currentDeckId: string;
  /** Histórico da persona, da partida mais nova à mais antiga. */
  readonly samples: readonly PersonaMatchSample[];
  /** Vitórias por Legend da temporada (Estatísticas). */
  readonly meta: readonly LegendResult[];
}

export interface DeckSwitch {
  readonly deckId: string;
  readonly reason: string;
  /** Vontade de trocar, depois da fidelidade (0..1). */
  readonly urge: number;
}

function rate(row: { readonly wins: number; readonly games: number }): number {
  return row.games === 0 ? 0 : row.wins / row.games;
}

function metaOf(meta: readonly LegendResult[], legend: string): number | null {
  const row = meta.find((entry) => entry.legend === legend);
  return row === undefined || row.games < DECK_SWITCH_META_MIN_GAMES ? null : rate(row);
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

/** O deck compatível que está ganhando mais que a referência, se houver. */
function bestCandidate(
  input: DeckSwitchInput,
  current: TournamentDeck,
  reference: number,
): { readonly deck: TournamentDeck; readonly winRate: number } | null {
  let best: { deck: TournamentDeck; winRate: number } | null = null;
  for (const deck of compatibleDecks(input.persona.styleId)) {
    if (deck.id === current.id) continue;
    const winRate = metaOf(input.meta, deck.legend);
    if (winRate === null || winRate < reference + DECK_SWITCH_META_MARGIN) continue;
    if (
      best === null ||
      winRate > best.winRate ||
      (winRate === best.winRate && deck.id < best.deck.id)
    ) {
      best = { deck, winRate };
    }
  }
  return best;
}

/**
 * `null` quando fica com o deck atual: poucas partidas com ele, nada melhor
 * nas Estatísticas, ou a fidelidade venceu o sorteio.
 */
export function decideDeckSwitch(input: DeckSwitchInput): DeckSwitch | null {
  const current = findTournamentDeck(input.currentDeckId);
  if (current === undefined) return null;
  const record = summarizeDeckRecord(input.samples, current.legend);
  if (record.streak < DECK_SWITCH_MIN_GAMES) return null;
  const own = rate({ wins: record.recentWins, games: record.recentGames });
  const currentMeta = metaOf(input.meta, current.legend);
  // Sem número da Legend atual nas Estatísticas, o próprio resultado é a régua.
  const candidate = bestCandidate(input, current, currentMeta ?? own);
  if (candidate === null) return null;
  const losing = Math.min(1, Math.max(0, (0.5 - own) * 4));
  const behind = Math.min(1, Math.max(0, (candidate.winRate - (currentMeta ?? own)) * 4));
  const loyalty = Math.min(1, Math.max(0, input.persona.loyalty));
  const urge = (1 - loyalty) * Math.min(1, losing + behind * (losing > 0 ? 1 : 0.5));
  // A partida mais recente muda a cada jogo; o tamanho do histórico para em
  // `PERSONA_HISTORY_LIMIT` e congelaria o sorteio.
  const draw = scatteredDraw(`deck-switch:${input.persona.id}`, `${input.samples[0]!.finishedAt}`);
  if (draw >= urge) return null;
  return {
    deckId: candidate.deck.id,
    urge,
    reason:
      `deck change: won ${record.recentWins} of ${record.recentGames} with ${current.legend}; ` +
      `${candidate.deck.legend} is winning ${percent(candidate.winRate)} of games`,
  };
}
