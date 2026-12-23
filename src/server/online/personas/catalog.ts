/**
 * Catálogo fixo das 24 personas do online (issue #1315, parte 1/5).
 *
 * Persona não é bot do "Play vs Bot": aqui ela é um jogador simulado das
 * filas, com nick próprio, card back, um dos 8 decks de torneio, estilo
 * (pesos da heurística), habilidade e faixa de tempo por jogada. Três personas
 * por deck; o nome do deck mostrado ao jogador é o nick da persona.
 *
 * Os nicks são inventados. A lista de nomes reais conferidos (fontes em
 * docs/tournament-decks.md) está em `tests/unit/online/personas-data.test.ts`.
 * Os horários (`activeHours`, UTC) definem quando cada persona costuma jogar;
 * ao menos uma persona de cada deck fica ativa em qualquer hora do dia.
 */

import type { CardbackId } from "@/lib/cosmetics";
import type { HeuristicWeights } from "@/lib/sim/ai";
import type { PersonaStyleId } from "./style";

export interface PersonaTimeRange {
  readonly minMs: number;
  readonly maxMs: number;
}

/** Inclusive start hour, exclusive end hour in UTC (0..24). */
export interface PersonaActiveHours {
  readonly startHour: number;
  readonly endHour: number;
}

export interface Persona {
  readonly id: string;
  readonly nick: string;
  readonly cardBack: CardbackId;
  /** Id do deck em `TOURNAMENT_DECKS` com que a persona começa (versão 0). */
  readonly tournamentDeckId: string;
  /** Estilo fixo: faixa de cada peso do planejador e Legends compatíveis (`style.ts`). */
  readonly styleId: PersonaStyleId;
  /** Fidelidade ao deck (0..1): perto de 1 quase nunca troca. */
  readonly loyalty: number;
  /** Pesos fixos da avaliação do estilo (nunca os pesos dos bots fixos). */
  readonly style: HeuristicWeights;
  /** Habilidade 0..100; quanto maior, menos ruído nas decisões. */
  readonly skill: number;
  /** Faixa de tempo por jogada (antes das decisões difíceis e do teto do relógio). */
  readonly turnTimeMs: PersonaTimeRange;
  /** Horas UTC em que costuma estar na fila (janela de 10 a 14 h, pode cruzar a meia-noite). */
  readonly activeHours: PersonaActiveHours;
  /** Chance (0..1) de recusar um pedido de Rematch. */
  readonly rematchRefuseRate: number;
  /** Chance (0..1) de desistir quando o oponente está a 1 ponto e 4+ à frente, no próprio turno. */
  readonly surrenderChance: number;
}

const style = (overrides: Partial<HeuristicWeights> = {}): HeuristicWeights => ({
  point: 5,
  conquer: 5,
  hold: 5,
  unit: 1,
  energy: 0.35,
  power: 0.8,
  damageTrade: 1,
  unusedEnergy: 0.1,
  reaction: 2,
  ...overrides,
});

const hours = (startHour: number, endHour: number): PersonaActiveHours => ({
  startHour,
  endHour,
});

export const PERSONAS: readonly Persona[] = [
  // Kennen – Heart of the Tempest
  {
    id: "kuroz7",
    nick: "kuroz7",
    cardBack: "cardback-calm",
    tournamentDeckId: "kennen-heart-of-the-tempest",
    styleId: "rusher",
    loyalty: 0.9,
    style: style({ point: 5.4, conquer: 5.2, unit: 1.05, reaction: 2.2 }),
    skill: 82,
    turnTimeMs: { minMs: 900, maxMs: 2400 },
    activeHours: hours(0, 12),
    rematchRefuseRate: 0.18,
    surrenderChance: 0.12,
  },
  {
    id: "flickerfox",
    nick: "flickerfox",
    cardBack: "cardback-fury",
    tournamentDeckId: "kennen-heart-of-the-tempest",
    styleId: "saver",
    loyalty: 0.35,
    style: style({ point: 4.4, conquer: 4.6, unit: 1.25, energy: 0.45, reaction: 1.7 }),
    skill: 64,
    turnTimeMs: { minMs: 1100, maxMs: 2800 },
    activeHours: hours(1, 14),
    rematchRefuseRate: 0.24,
    surrenderChance: 0.18,
  },
  {
    id: "RuneRush99",
    nick: "RuneRush99",
    cardBack: "cardback-archive-gold",
    tournamentDeckId: "kennen-heart-of-the-tempest",
    styleId: "rusher",
    loyalty: 0.3,
    style: style({ point: 5.8, conquer: 5.5, damageTrade: 1.15, unit: 0.95 }),
    skill: 48,
    turnTimeMs: { minMs: 1200, maxMs: 3600 },
    activeHours: hours(2, 13),
    rematchRefuseRate: 0.3,
    surrenderChance: 0.28,
  },
  // Sett – The Boss
  {
    id: "VoidMuncher",
    nick: "VoidMuncher",
    cardBack: "cardback-body",
    tournamentDeckId: "sett-the-boss",
    styleId: "holder",
    loyalty: 0.92,
    style: style({ hold: 5.6, unit: 1.25, damageTrade: 1.3, energy: 0.3 }),
    skill: 78,
    turnTimeMs: { minMs: 1000, maxMs: 2600 },
    activeHours: hours(3, 13),
    rematchRefuseRate: 0.16,
    surrenderChance: 0.1,
  },
  {
    id: "BrassBrawler",
    nick: "BrassBrawler",
    cardBack: "cardback-fury",
    tournamentDeckId: "sett-the-boss",
    styleId: "holder",
    loyalty: 0.7,
    style: style({ hold: 6, unit: 1.4, damageTrade: 1.45, power: 0.5, reaction: 1.5 }),
    skill: 56,
    turnTimeMs: { minMs: 1300, maxMs: 3200 },
    activeHours: hours(4, 15),
    rematchRefuseRate: 0.22,
    surrenderChance: 0.22,
  },
  {
    id: "stack4ever",
    nick: "stack4ever",
    cardBack: "cardback-order",
    tournamentDeckId: "sett-the-boss",
    styleId: "saver",
    loyalty: 0.45,
    style: style({ hold: 5.8, conquer: 4.4, unit: 1.3, damageTrade: 1.2, unusedEnergy: 0.05 }),
    skill: 41,
    turnTimeMs: { minMs: 1400, maxMs: 4000 },
    activeHours: hours(5, 19),
    rematchRefuseRate: 0.28,
    surrenderChance: 0.34,
  },
  // Rek'sai – Void Burrower
  {
    id: "SandCastle",
    nick: "SandCastle",
    cardBack: "cardback-body",
    tournamentDeckId: "reksai-void-burrower",
    styleId: "rusher",
    loyalty: 0.8,
    style: style({ conquer: 5.8, point: 5.5, unit: 1.1, damageTrade: 1.15 }),
    skill: 75,
    turnTimeMs: { minMs: 950, maxMs: 2300 },
    activeHours: hours(6, 20),
    rematchRefuseRate: 0.2,
    surrenderChance: 0.14,
  },
  {
    id: "GloomKnight",
    nick: "GloomKnight",
    cardBack: "cardback-chaos",
    tournamentDeckId: "reksai-void-burrower",
    styleId: "rusher",
    loyalty: 0.55,
    style: style({ conquer: 6.2, hold: 4.6, unit: 1.3, energy: 0.28 }),
    skill: 60,
    turnTimeMs: { minMs: 1150, maxMs: 3000 },
    activeHours: hours(7, 17),
    rematchRefuseRate: 0.25,
    surrenderChance: 0.17,
  },
  {
    id: "BorrowedTide",
    nick: "BorrowedTide",
    cardBack: "cardback-calm",
    tournamentDeckId: "reksai-void-burrower",
    styleId: "gambler",
    loyalty: 0.25,
    style: style({ conquer: 5.2, point: 4.8, unit: 1.15, damageTrade: 1.35, reaction: 1.6 }),
    skill: 44,
    turnTimeMs: { minMs: 1300, maxMs: 3700 },
    activeHours: hours(8, 20),
    rematchRefuseRate: 0.32,
    surrenderChance: 0.26,
  },
  // Azir – Emperor of the Sands
  {
    id: "Zapz1n",
    nick: "Zapz1n",
    cardBack: "cardback-order",
    tournamentDeckId: "azir-emperor-of-the-sands",
    styleId: "holder",
    loyalty: 0.95,
    style: style({ unit: 1.35, hold: 5.4, energy: 0.3, reaction: 2.1 }),
    skill: 80,
    turnTimeMs: { minMs: 900, maxMs: 2500 },
    activeHours: hours(9, 20),
    rematchRefuseRate: 0.17,
    surrenderChance: 0.11,
  },
  {
    id: "Sunspire",
    nick: "Sunspire",
    cardBack: "cardback-mind",
    tournamentDeckId: "azir-emperor-of-the-sands",
    styleId: "holder",
    loyalty: 0.5,
    style: style({ unit: 1.5, point: 5.3, conquer: 5.2, power: 0.6 }),
    skill: 57,
    turnTimeMs: { minMs: 1200, maxMs: 3100 },
    activeHours: hours(10, 0),
    rematchRefuseRate: 0.23,
    surrenderChance: 0.2,
  },
  {
    id: "gildedpawn",
    nick: "gildedpawn",
    cardBack: "cardback-archive-gold",
    tournamentDeckId: "azir-emperor-of-the-sands",
    styleId: "saver",
    loyalty: 0.6,
    style: style({ unit: 1.55, hold: 5.8, energy: 0.25, unusedEnergy: 0.04 }),
    skill: 39,
    turnTimeMs: { minMs: 1400, maxMs: 3800 },
    activeHours: hours(11, 21),
    rematchRefuseRate: 0.26,
    surrenderChance: 0.32,
  },
  // Nasus – Curator of the Sands
  {
    id: "Nyxtral",
    nick: "Nyxtral",
    cardBack: "cardback-mind",
    tournamentDeckId: "nasus-curator-of-the-sands",
    styleId: "holder",
    loyalty: 0.88,
    style: style({ hold: 5.7, power: 0.9, damageTrade: 1.2, energy: 0.32 }),
    skill: 84,
    turnTimeMs: { minMs: 900, maxMs: 2400 },
    activeHours: hours(12, 1),
    rematchRefuseRate: 0.15,
    surrenderChance: 0.09,
  },
  {
    id: "CuratorKid",
    nick: "CuratorKid",
    cardBack: "cardback-chaos",
    tournamentDeckId: "nasus-curator-of-the-sands",
    styleId: "holder",
    loyalty: 0.65,
    style: style({ hold: 5.4, unit: 1.2, point: 5.2, damageTrade: 1.1 }),
    skill: 62,
    turnTimeMs: { minMs: 1100, maxMs: 2900 },
    activeHours: hours(13, 1),
    rematchRefuseRate: 0.21,
    surrenderChance: 0.19,
  },
  {
    id: "DustJackal",
    nick: "DustJackal",
    cardBack: "cardback-body",
    tournamentDeckId: "nasus-curator-of-the-sands",
    styleId: "saver",
    loyalty: 0.4,
    style: style({ hold: 6.1, unit: 1.35, power: 1, reaction: 1.5 }),
    skill: 46,
    turnTimeMs: { minMs: 1350, maxMs: 3600 },
    activeHours: hours(14, 3),
    rematchRefuseRate: 0.3,
    surrenderChance: 0.3,
  },
  // Fiora – Grand Duelist
  {
    id: "TempoBlade",
    nick: "TempoBlade",
    cardBack: "cardback-fury",
    tournamentDeckId: "fiora-grand-duelist",
    styleId: "saver",
    loyalty: 0.96,
    style: style({ damageTrade: 1.45, unit: 1.2, hold: 5.3, reaction: 2.3 }),
    skill: 86,
    turnTimeMs: { minMs: 850, maxMs: 2200 },
    activeHours: hours(15, 1),
    rematchRefuseRate: 0.14,
    surrenderChance: 0.08,
  },
  {
    id: "riposte_gg",
    nick: "riposte_gg",
    cardBack: "cardback-order",
    tournamentDeckId: "fiora-grand-duelist",
    styleId: "saver",
    loyalty: 0.75,
    style: style({ damageTrade: 1.6, unit: 1.3, hold: 5, reaction: 2.2, energy: 0.3 }),
    skill: 66,
    turnTimeMs: { minMs: 1050, maxMs: 2700 },
    activeHours: hours(16, 3),
    rematchRefuseRate: 0.2,
    surrenderChance: 0.16,
  },
  {
    id: "SilverParry",
    nick: "SilverParry",
    cardBack: "cardback-archive-gold",
    tournamentDeckId: "fiora-grand-duelist",
    styleId: "gambler",
    loyalty: 0.5,
    style: style({ damageTrade: 1.5, unit: 1.25, reaction: 1.9, conquer: 4.6 }),
    skill: 50,
    turnTimeMs: { minMs: 1250, maxMs: 3400 },
    activeHours: hours(17, 4),
    rematchRefuseRate: 0.29,
    surrenderChance: 0.25,
  },
  // Irelia – Blade Dancer
  {
    id: "BladeCadence",
    nick: "BladeCadence",
    cardBack: "cardback-calm",
    tournamentDeckId: "irelia-blade-dancer",
    styleId: "rusher",
    loyalty: 0.85,
    style: style({ conquer: 5.6, unit: 1.3, power: 0.7, damageTrade: 1.1 }),
    skill: 81,
    turnTimeMs: { minMs: 900, maxMs: 2500 },
    activeHours: hours(18, 8),
    rematchRefuseRate: 0.19,
    surrenderChance: 0.13,
  },
  {
    id: "dancinblades",
    nick: "dancinblades",
    cardBack: "cardback-fury",
    tournamentDeckId: "irelia-blade-dancer",
    styleId: "rusher",
    loyalty: 0.6,
    style: style({ conquer: 5.9, point: 5.4, unit: 1.4, energy: 0.4 }),
    skill: 59,
    turnTimeMs: { minMs: 1150, maxMs: 3000 },
    activeHours: hours(19, 8),
    rematchRefuseRate: 0.27,
    surrenderChance: 0.21,
  },
  {
    id: "IoniaOrBust",
    nick: "IoniaOrBust",
    cardBack: "cardback-mind",
    tournamentDeckId: "irelia-blade-dancer",
    styleId: "gambler",
    loyalty: 0.2,
    style: style({ conquer: 5.1, unit: 1.45, hold: 5.3, reaction: 1.7 }),
    skill: 43,
    turnTimeMs: { minMs: 1300, maxMs: 3900 },
    activeHours: hours(20, 6),
    rematchRefuseRate: 0.31,
    surrenderChance: 0.36,
  },
  // Diana – Scorn of the Moon
  {
    id: "MoonlitTilt",
    nick: "MoonlitTilt",
    cardBack: "cardback-mind",
    tournamentDeckId: "diana-scorn-of-the-moon",
    styleId: "gambler",
    loyalty: 0.7,
    style: style({ point: 5.6, conquer: 5.4, damageTrade: 1.25, reaction: 2.1 }),
    skill: 79,
    turnTimeMs: { minMs: 950, maxMs: 2400 },
    activeHours: hours(21, 9),
    rematchRefuseRate: 0.18,
    surrenderChance: 0.12,
  },
  {
    id: "lunar_lynx",
    nick: "lunar_lynx",
    cardBack: "cardback-chaos",
    tournamentDeckId: "diana-scorn-of-the-moon",
    styleId: "rusher",
    loyalty: 0.45,
    style: style({ point: 5.1, conquer: 5.7, unit: 1.15, power: 0.85 }),
    skill: 61,
    turnTimeMs: { minMs: 1100, maxMs: 2900 },
    activeHours: hours(22, 8),
    rematchRefuseRate: 0.24,
    surrenderChance: 0.18,
  },
  {
    id: "EclipseMain",
    nick: "EclipseMain",
    cardBack: "cardback-calm",
    tournamentDeckId: "diana-scorn-of-the-moon",
    styleId: "holder",
    loyalty: 0.3,
    style: style({ point: 5.3, conquer: 5, hold: 5.5, damageTrade: 1.15, reaction: 1.8 }),
    skill: 47,
    turnTimeMs: { minMs: 1300, maxMs: 3700 },
    activeHours: hours(23, 13),
    rematchRefuseRate: 0.28,
    surrenderChance: 0.31,
  },
];

/**
 * Identidade Ranked fixa de cada persona (`personas.ranked_id` na migration
 * 0016, #1316/#1317): não é conta no Auth; é o `accountId` que o Elo usa em
 * `ranked_profiles`/`ranked_matches` e que a Classificação mostra pelo nick.
 * O teste `personas-data.test.ts` confere este mapa contra o SQL da migration.
 */
export const PERSONA_RANKED_IDS: Readonly<Record<string, string>> = Object.freeze({
  kuroz7: "93ffd3b1-100f-5af4-a870-274a0ff75075",
  flickerfox: "48b47c34-ec30-50ba-a6b6-5c48056584f1",
  RuneRush99: "8662ba10-3fb2-5f31-a86a-248d64191a9a",
  VoidMuncher: "86c570ea-7dc4-5fd8-a7a8-02f363a15200",
  BrassBrawler: "1e834837-d21f-5196-abc7-6ee8994c8fe6",
  stack4ever: "1adfe9ec-a5ed-550e-af60-f8db185d843b",
  SandCastle: "f0d977b5-a8b1-57a2-a0e3-c5f7556ddb74",
  GloomKnight: "0b4b8010-1da0-554c-aab1-37fc93ae80dd",
  BorrowedTide: "df6658a2-5487-558a-aa1b-72cf62c8665c",
  Zapz1n: "8109de80-1fbc-5e6f-a8e2-027966dc64b4",
  Sunspire: "1ad1ddf5-d054-5666-ac95-a05d47a64dd9",
  gildedpawn: "368d10a5-bd96-547f-a840-30f2d613bfae",
  Nyxtral: "b4480424-f8c0-57c7-aec6-21865f39411e",
  CuratorKid: "3e16d450-0c13-5bad-acfd-b34848cebab4",
  DustJackal: "f09a3683-33ee-5880-a399-51b5ec6c31e3",
  TempoBlade: "3dd6371c-1ad9-5293-a1dc-47845b53d374",
  riposte_gg: "523862b0-e4c2-5f53-ac7b-846fa15cc2d7",
  SilverParry: "36970971-d8b0-5bf0-a6e2-28bb15f94e4f",
  BladeCadence: "1a45f850-438d-51eb-a8eb-f7f14d34766d",
  dancinblades: "3d531c9b-779d-5ce5-adc2-a8d525863826",
  IoniaOrBust: "0bb4a28e-1315-5f1c-a6c9-5bd3401be73c",
  MoonlitTilt: "7e0f271a-05a3-5614-a4cf-6a8d23f9d072",
  lunar_lynx: "11354813-c361-5958-a4aa-077fa33d39f7",
  EclipseMain: "ae7fd7ad-5b3d-54b0-a7a1-e25bc8e359e5",
});

/** Fixed Ranked UUID of a persona id; throws for an unknown catalog id. */
export function personaRankedId(personaId: string): string {
  const rankedId = PERSONA_RANKED_IDS[personaId];
  if (rankedId === undefined) throw new Error(`Unknown persona ranked id: ${personaId}`);
  return rankedId;
}

export const PERSONA_IDS: readonly string[] = PERSONAS.map((persona) => persona.id);

export function findPersona(id: string): Persona | undefined {
  return PERSONAS.find((persona) => persona.id === id);
}

export function personasByDeck(deckId: string): readonly Persona[] {
  return PERSONAS.filter((persona) => persona.tournamentDeckId === deckId);
}
