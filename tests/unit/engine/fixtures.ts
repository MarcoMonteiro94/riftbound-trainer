import {
  cardInstanceId,
  emptyRunePool,
  type CardDefinitionMap,
  type CardInstance,
  type GameState,
  type PlayerZones,
  type Seat,
} from "@/lib/sim/engine";
import { BASIC_RUNE_ABILITIES } from "@/lib/sim/scripts/cards";
import { emptyTurnCounters } from "@/lib/sim/engine/turn-counters";

/** Card definitions used by the engine tests. */
export const DEFS: CardDefinitionMap = {
  unit: {
    id: "unit",
    name: "Test Unit",
    type: "unit",
    domains: ["fury"],
    energyCost: 2,
    powerCost: ["fury"],
    might: 3,
    tags: [],
  },
  zeroUnit: {
    id: "zeroUnit",
    name: "Zero Might Unit",
    type: "unit",
    domains: ["fury"],
    energyCost: 0,
    powerCost: [],
    might: 0,
    tags: [],
  },
  rune: {
    id: "rune",
    name: "Fury Rune",
    type: "rune",
    domains: ["fury"],
    energyCost: 0,
    powerCost: [],
    tags: [],
    // 164.2: the Basic Rune script.
    abilities: BASIC_RUNE_ABILITIES,
  },
  calmRune: {
    id: "calmRune",
    name: "Calm Rune",
    type: "rune",
    domains: ["calm"],
    energyCost: 0,
    powerCost: [],
    tags: [],
    // 164.2: the Basic Rune script.
    abilities: BASIC_RUNE_ABILITIES,
  },
  mindRune: {
    id: "mindRune",
    name: "Mind Rune",
    type: "rune",
    domains: ["mind"],
    energyCost: 0,
    powerCost: [],
    tags: [],
    // 164.2: the Basic Rune script.
    abilities: BASIC_RUNE_ABILITIES,
  },
  battlefield: {
    id: "battlefield",
    name: "Test Battlefield",
    type: "battlefield",
    domains: [],
    energyCost: 0,
    powerCost: [],
    tags: [],
  },
};

function emptyZones(): PlayerZones {
  return {
    mainDeck: [],
    runeDeck: [],
    hand: [],
    trash: [],
    banishment: [],
    base: [],
    championZone: [],
    legendZone: [],
    points: 0,
  };
}

function card(id: string, defId: string, owner: Seat): CardInstance {
  return {
    id: cardInstanceId(id),
    defId,
    owner,
    controller: owner,
    exhausted: false,
    damage: 0,
    damageBy: {},
    lastDamage: null,
  };
}

/**
 * A small game in progress: each player has a deck, a hand card, a rune in the
 * deck and a unit in base, plus one battlefield. Built by hand because match
 * setup belongs to a later issue.
 */
export function makeState(seed = 42): GameState {
  const cards: Record<string, CardInstance> = {};
  const add = (instance: CardInstance) => {
    cards[instance.id] = instance;
    return instance.id;
  };
  const p1: PlayerZones = {
    ...emptyZones(),
    mainDeck: [add(card("c1", "unit", "p1")), add(card("c2", "unit", "p1"))],
    hand: [add(card("c3", "unit", "p1"))],
    runeDeck: [add(card("c4", "rune", "p1"))],
    base: [add(card("c5", "unit", "p1"))],
  };
  const p2: PlayerZones = {
    ...emptyZones(),
    mainDeck: [add(card("c6", "unit", "p2"))],
    hand: [add(card("c7", "unit", "p2"))],
    base: [add(card("c8", "unit", "p2"))],
  };
  const bf = add(card("c9", "battlefield", "p1"));

  return {
    seq: 0,
    rng: { state: seed >>> 0 },
    nextInstance: 10,
    cards,
    players: { p1, p2 },
    battlefields: [
      {
        card: bf,
        owner: "p1",
        controller: null,
        contestedBy: null,
        units: [],
        gear: [],
        facedown: null,
        staged: { showdown: false, combat: false },
      },
    ],
    chain: { items: [], priority: "p1", passes: [] },
    pendingTasks: [],
    pendingDecision: null,
    resolving: false,
    runePools: { p1: emptyRunePool(), p2: emptyRunePool() },
    turn: {
      number: 1,
      turnPlayer: "p1",
      firstPlayer: "p1",
      phase: "main",
      step: null,
      mulliganPending: { p1: false, p2: false },
      turnsStarted: { p1: 1, p2: 0 },
    },
    status: { kind: "playing" },
    victoryScore: 8,
    showdown: null,
    scoredThisTurn: { p1: [], p2: [] },
    conqueredThisTurn: { p1: [], p2: [] },
    finalizedThisTurn: { p1: [], p2: [] },
    activatedAbilitiesThisTurn: { p1: [], p2: [] },
    unitDeathsThisTurn: { p1: 0, p2: 0 },
    unitDeathsDuringBeginningThisTurn: { p1: 0, p2: 0 },
    turnCounters: emptyTurnCounters(),
    replacements: [],
    effects: [],
    nextTimestamp: 0,
    abilityUses: {},
    pendingTriggers: [],
    delayed: [],
    linked: {},
  };
}
