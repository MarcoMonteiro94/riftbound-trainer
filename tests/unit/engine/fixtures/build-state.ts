/**
 * `buildState`: a match in the Turn Player's Main Phase, Neutral Open, with
 * Priority on the Turn Player, assembled zone by zone from definition ids so
 * a test can set up exactly the scenario it needs. Instance ids are
 * `c0`, `c1`… in the order the cards are listed (p1 first, then p2, then the
 * battlefields).
 */

import {
  SEATS,
  assertConservation,
  cardInstanceId,
  emptyRunePool,
  opponentOf,
  type BattlefieldState,
  type CardInstance,
  type CardInstanceId,
  type GameState,
  type PlayerZones,
  type Seat,
} from "@/lib/sim/engine";
import { DECK_A, DECK_B } from "./decks";
import { emptyTurnCounters } from "@/lib/sim/engine/turn-counters";

export interface SeatSetup {
  readonly hand?: readonly string[];
  readonly mainDeck?: readonly string[];
  /** Permanents in the Base (units come in ready). */
  readonly base?: readonly string[];
  /** Ready runes in the Base. */
  readonly runes?: readonly string[];
  /** Exhausted runes in the Base. */
  readonly exhaustedRunes?: readonly string[];
  readonly runeDeck?: readonly string[];
  readonly champion?: string;
  readonly legend?: string;
  readonly sideLegends?: readonly string[];
  readonly collection?: readonly string[];
}

export interface BuildOptions {
  readonly seed?: number;
  readonly turnPlayer?: Seat;
  readonly turn?: number;
  readonly p1?: SeatSetup;
  readonly p2?: SeatSetup;
}

const DEFAULTS: Record<Seat, SeatSetup> = {
  p1: { legend: DECK_A.legend, mainDeck: DECK_A.mainDeck.slice(0, 5) },
  p2: { legend: DECK_B.legend, mainDeck: DECK_B.mainDeck.slice(0, 5) },
};

export function buildState(options: BuildOptions = {}): GameState {
  const turnPlayer = options.turnPlayer ?? "p1";
  const cards: Record<CardInstanceId, CardInstance> = {};
  let next = 0;
  const add = (defId: string, owner: Seat, exhausted = false): CardInstanceId => {
    const id = cardInstanceId(`c${next++}`);
    cards[id] = {
      id,
      defId,
      owner,
      controller: owner,
      exhausted,
      damage: 0,
      damageBy: {},
      lastDamage: null,
    };
    return id;
  };

  const players = {} as Record<Seat, PlayerZones>;
  for (const seat of SEATS) {
    const setup = { ...DEFAULTS[seat], ...options[seat] };
    const many = (defIds: readonly string[] | undefined, exhausted = false) =>
      (defIds ?? []).map((defId) => add(defId, seat, exhausted));
    players[seat] = {
      legendZone: setup.legend ? [add(setup.legend, seat)] : [],
      ...(setup.sideLegends === undefined ? {} : { sideLegends: many(setup.sideLegends) }),
      ...(setup.collection === undefined ? {} : { collection: many(setup.collection) }),
      championZone: setup.champion ? [add(setup.champion, seat)] : [],
      hand: many(setup.hand),
      mainDeck: many(setup.mainDeck),
      base: [...many(setup.base), ...many(setup.runes), ...many(setup.exhaustedRunes, true)],
      runeDeck: many(setup.runeDeck),
      trash: [],
      banishment: [],
      points: 0,
    };
  }
  const battlefields: BattlefieldState[] = SEATS.map((seat) => ({
    card: add(seat === "p1" ? DECK_A.battlefields[0]! : DECK_B.battlefields[0]!, seat),
    owner: seat,
    controller: null,
    contestedBy: null,
    units: [],
    gear: [],
    facedown: null,
    staged: { showdown: false, combat: false },
  }));

  const number = options.turn ?? 1;
  const state: GameState = {
    seq: 0,
    rng: { state: (options.seed ?? 7) >>> 0 },
    nextInstance: next,
    cards,
    players,
    battlefields,
    chain: { items: [], priority: turnPlayer, passes: [] },
    pendingTasks: [],
    pendingDecision: null,
    resolving: false,
    runePools: { p1: emptyRunePool(), p2: emptyRunePool() },
    turn: {
      number,
      turnPlayer,
      firstPlayer: number % 2 === 1 ? turnPlayer : opponentOf(turnPlayer),
      phase: "main",
      step: null,
      mulliganPending: { p1: false, p2: false },
      turnsStarted: {
        [turnPlayer]: Math.ceil(number / 2),
        [opponentOf(turnPlayer)]: Math.floor(number / 2),
      } as Record<Seat, number>,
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
  assertConservation(state);
  return state;
}
