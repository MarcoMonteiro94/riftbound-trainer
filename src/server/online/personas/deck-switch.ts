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
 * Só conta o que aconteceu depois da última melhoria dos bots, e cada deck
 * fica com 2 a 5 personas; quem saiu volta ao deck do catálogo quando um
 * desses limites pede (#1479).
 *
 * Puro: os números entram como argumento.
 */

import type { LegendResult, PersonaMatchSample } from "@/lib/sim/online";
import { findTournamentDeck, type TournamentDeck } from "@/lib/sim/cards";
import { PERSONAS, type Persona } from "./catalog";
import { scatteredDraw } from "./hash";
import { compatibleDecks } from "./style";
import { usableDeckId } from "./versions";

/**
 * Última melhoria dos bots em produção (#1479). Resultados anteriores dizem como
 * o bot jogava o deck, não como joga hoje, e não contam para a troca. Avançar
 * quando uma melhoria que muda o desempenho dos decks chegar à produção.
 */
export const BOTS_IMPROVED_AT = Date.UTC(2026, 11, 25, 1, 41);
/** Um deck com esse tanto de personas não recebe mais ninguém. */
export const DECK_MAX_PERSONAS = 5;
/** Ninguém sai de um deck que ficaria com menos que isso. */
export const DECK_MIN_PERSONAS = 2;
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

/** Personas por deck (id do deck de torneio). */
export type DeckCounts = ReadonlyMap<string, number>;

/**
 * O deck atual de todas as personas: o da última versão gravada (`latest`, por
 * id de persona) ou, sem versão, o do catálogo.
 */
export function countPersonaDecks(latest: Readonly<Record<string, string>>): DeckCounts {
  const counts = new Map<string, number>();
  for (const persona of PERSONAS) {
    const deckId = usableDeckId(persona, latest[persona.id]);
    counts.set(deckId, (counts.get(deckId) ?? 0) + 1);
  }
  return counts;
}

/** O histórico que decide a troca: só o de `since` em diante. */
export function summarizeJudgedRecord(
  samples: readonly PersonaMatchSample[],
  legend: string,
  since: number,
): DeckRecord {
  return summarizeDeckRecord(
    samples.filter((sample) => sample.finishedAt >= since),
    legend,
  );
}

export interface DeckSwitchInput {
  readonly persona: Persona;
  readonly currentDeckId: string;
  /** Histórico da persona, da partida mais nova à mais antiga. */
  readonly samples: readonly PersonaMatchSample[];
  /** Vitórias por Legend da temporada (Estatísticas), já de `since` em diante. */
  readonly meta: readonly LegendResult[];
  readonly deckCounts: DeckCounts;
  /** Partidas anteriores não contam para a troca. */
  readonly since: number;
}

export interface DeckSwitch {
  readonly deckId: string;
  readonly reason: string;
  /** Vontade de trocar, depois da fidelidade (0..1); 1 na volta ao catálogo. */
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
    if (deck.id === current.id || deck.id === input.persona.formerDeckId) continue;
    if ((input.deckCounts.get(deck.id) ?? 0) >= DECK_MAX_PERSONAS) continue;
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

/** A volta ao deck do catálogo, sem sorteio nem amostra mínima. */
function returnHome(input: DeckSwitchInput, current: TournamentDeck): DeckSwitch | null {
  const home = findTournamentDeck(input.persona.tournamentDeckId);
  if (home === undefined || home.id === current.id) return null;
  const here = input.deckCounts.get(current.id) ?? 0;
  const there = input.deckCounts.get(home.id) ?? 0;
  const back = `deck change: back to ${home.legend}`;
  if (there < DECK_MIN_PERSONAS) {
    const reason = `${back}, which had fewer than ${DECK_MIN_PERSONAS} personas`;
    return { deckId: home.id, urge: 1, reason };
  }
  if (here > DECK_MAX_PERSONAS && there < DECK_MAX_PERSONAS) {
    const reason = `${back}, ${current.legend} had more than ${DECK_MAX_PERSONAS} personas`;
    return { deckId: home.id, urge: 1, reason };
  }
  return null;
}

/**
 * `null` quando fica com o deck atual: deck com poucas personas, poucas
 * partidas com ele, nada melhor nas Estatísticas, ou a fidelidade venceu o
 * sorteio.
 */
export function decideDeckSwitch(input: DeckSwitchInput): DeckSwitch | null {
  const current = findTournamentDeck(input.currentDeckId);
  if (current === undefined) return null;
  if ((input.deckCounts.get(current.id) ?? 0) <= DECK_MIN_PERSONAS) return null;
  const back = returnHome(input, current);
  if (back !== null) return back;
  const record = summarizeJudgedRecord(input.samples, current.legend, input.since);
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
