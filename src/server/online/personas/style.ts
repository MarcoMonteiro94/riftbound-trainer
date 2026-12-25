/**
 * Estilo fixo das personas (#1318): faixa própria para cada peso da avaliação
 * do planejador de turno (`TurnPlannerWeights`, #1329). O aprendizado mexe nos
 * pesos da persona, mas nunca sai da faixa do estilo dela.
 *
 * Os quatro estilos cobrem os eixos da issue: atacar cedo (`rusher`), segurar
 * campo (`holder`), guardar recurso (`saver`) e arriscar (`gambler`). Cada um
 * também diz com quais Legends combina (a troca de deck só sai dessa lista).
 *
 * Cada estilo liga os próprios termos da nota (#1476, `turn-style.ts`):
 * `pressure` (rusher), `guard` e `caution` (holder), `reserve` e `caution`
 * (saver), `risk` (gambler). Reescalar só os outros pesos quase não muda jogada.
 *
 * Os pesos da heurística (`Persona.style`) continuam fixos: são eles que
 * ordenam os candidatos e respondem às decisões pendentes do planejador.
 * Os bots de "Play vs Bot" não usam nada daqui.
 *
 * Puro: sem React, DB, rede ou relógio.
 */

import { DEFAULT_TURN_PLANNER_WEIGHTS, type TurnPlannerWeights } from "@/lib/sim/ai";
import { TOURNAMENT_DECKS, type TournamentDeck } from "@/lib/sim/cards";

/** Pesos que o estilo limita e o aprendizado ajusta (`win` é constante). */
export const PERSONA_WEIGHT_KEYS = [
  "point",
  "hold",
  "unit",
  "hand",
  "unusedEnergy",
  "response",
  "pressure",
  "reserve",
  "caution",
  "guard",
  "risk",
] as const;
export type PersonaWeightKey = (typeof PERSONA_WEIGHT_KEYS)[number];
export type PersonaWeights = Readonly<Record<PersonaWeightKey, number>>;

export const PERSONA_STYLE_IDS = ["rusher", "holder", "saver", "gambler"] as const;
export type PersonaStyleId = (typeof PERSONA_STYLE_IDS)[number];

export interface PersonaStyleSpec {
  readonly id: PersonaStyleId;
  /** O que o estilo privilegia (documentação; nunca vai para a UI). */
  readonly summary: string;
  /** Faixa fechada `[min, max]` de cada peso. */
  readonly ranges: Readonly<Record<PersonaWeightKey, readonly [number, number]>>;
  /** Nomes das Legends que combinam com o estilo. */
  readonly legends: readonly string[];
}

const KENNEN = "Kennen - Heart of the Tempest";
const SETT = "Sett - The Boss";
const REKSAI = "Rek'sai - Void Burrower";
const AZIR = "Azir - Emperor of the Sands";
const NASUS = "Nasus - Curator of the Sands";
const FIORA = "Fiora - Grand Duelist";
const IRELIA = "Irelia - Blade Dancer";
const DIANA = "Diana - Scorn of the Moon";
const VEX = "Vex - Gloomist";

export const PERSONA_STYLES: Readonly<Record<PersonaStyleId, PersonaStyleSpec>> = Object.freeze({
  rusher: {
    id: "rusher",
    summary: "attacks early: values points and spending everything",
    ranges: {
      point: [5.5, 8],
      hold: [3, 5],
      unit: [0.25, 0.55],
      hand: [0, 0.08],
      unusedEnergy: [0.25, 0.55],
      response: [0.5, 1],
      pressure: [0.5, 1.5],
      reserve: [0, 0],
      caution: [0, 0],
      guard: [0, 0],
      risk: [0, 0],
    },
    legends: [KENNEN, REKSAI, IRELIA, DIANA],
  },
  holder: {
    id: "holder",
    summary: "holds the Battlefields: values keeping control and surviving units",
    ranges: {
      point: [3.5, 5.5],
      hold: [4.5, 7],
      unit: [0.45, 0.85],
      hand: [0.02, 0.12],
      unusedEnergy: [0.15, 0.4],
      response: [0.9, 1.4],
      pressure: [0, 0],
      reserve: [0, 0],
      caution: [0.4, 1.2],
      guard: [0.6, 1.4],
      risk: [0, 0],
    },
    legends: [SETT, AZIR, NASUS, DIANA, VEX],
  },
  saver: {
    id: "saver",
    summary: "keeps resources: values cards in hand and the opponent's reply",
    ranges: {
      point: [3.5, 5],
      hold: [3, 5],
      unit: [0.55, 0.95],
      hand: [0.15, 0.5],
      unusedEnergy: [0.02, 0.2],
      response: [1, 1.6],
      pressure: [0, 0],
      reserve: [0.6, 1.2],
      caution: [0.5, 1.5],
      guard: [0, 0],
      risk: [0, 0],
    },
    legends: [KENNEN, SETT, AZIR, NASUS, FIORA],
  },
  gambler: {
    id: "gambler",
    summary: "takes risks: chases points and mostly ignores the reply",
    ranges: {
      point: [6, 9],
      hold: [2.5, 4.5],
      unit: [0.2, 0.5],
      hand: [0, 0.1],
      unusedEnergy: [0.2, 0.5],
      response: [0.2, 0.7],
      pressure: [0, 0],
      reserve: [0, 0],
      caution: [0, 0],
      guard: [0, 0],
      risk: [0.4, 1.2],
    },
    legends: [REKSAI, FIORA, IRELIA, DIANA],
  },
});

/** Casas decimais guardadas nos pesos (a aritmética não acumula resíduo). */
export function roundWeight(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Pesos de partida do estilo: o meio de cada faixa (versão 0 de toda persona). */
export function baselineWeights(styleId: PersonaStyleId): PersonaWeights {
  const { ranges } = PERSONA_STYLES[styleId];
  return Object.fromEntries(
    PERSONA_WEIGHT_KEYS.map((key) => [key, roundWeight((ranges[key][0] + ranges[key][1]) / 2)]),
  ) as unknown as PersonaWeights;
}

/** Leva cada peso para dentro da faixa do estilo (peso ausente/inválido: o meio). */
export function clampWeights(
  styleId: PersonaStyleId,
  weights: Readonly<Partial<Record<PersonaWeightKey, number>>>,
): PersonaWeights {
  const { ranges } = PERSONA_STYLES[styleId];
  const base = baselineWeights(styleId);
  return Object.fromEntries(
    PERSONA_WEIGHT_KEYS.map((key) => {
      const [min, max] = ranges[key];
      const value = weights[key];
      if (typeof value !== "number" || !Number.isFinite(value)) return [key, base[key]];
      return [key, roundWeight(Math.min(max, Math.max(min, value)))];
    }),
  ) as unknown as PersonaWeights;
}

export function weightsWithinStyle(styleId: PersonaStyleId, weights: PersonaWeights): boolean {
  const { ranges } = PERSONA_STYLES[styleId];
  return PERSONA_WEIGHT_KEYS.every((key) => {
    const value = weights[key];
    return Number.isFinite(value) && value >= ranges[key][0] && value <= ranges[key][1];
  });
}

/** Pesos completos para o planejador (`win` e o resto são os padrões dele). */
export function plannerWeightsOf(weights: PersonaWeights): TurnPlannerWeights {
  return { ...DEFAULT_TURN_PLANNER_WEIGHTS, ...weights };
}

/** Os decks de torneio cuja Legend combina com o estilo. */
export function compatibleDecks(styleId: PersonaStyleId): readonly TournamentDeck[] {
  const { legends } = PERSONA_STYLES[styleId];
  return TOURNAMENT_DECKS.filter((deck) => legends.includes(deck.legend));
}

export function isCompatibleDeck(styleId: PersonaStyleId, deckId: string): boolean {
  return compatibleDecks(styleId).some((deck) => deck.id === deckId);
}
