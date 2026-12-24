/**
 * Match construction: the Setup Process of a 1v1 Duel (110–118, 487).
 *
 * Everything random (the battlefield each player puts in, both shuffles, the
 * First Player) comes from the rng seeded by the config, in a fixed order, so
 * the same config always builds the same state. Setup stops at the mulligan
 * (117): the `mulligan` intent takes it from there.
 */

import { produce } from "immer";
import {
  battlefieldOptions,
  DUEL_VICTORY_SCORE,
  OPENING_HAND_SIZE,
  gameConfigSchema,
  type DeckConfig,
  type GameConfigInput,
} from "./config";
import type { EngineRules } from "./chain";
import { drawCards } from "./deck";
import { DEFAULT_RULES } from "./rules";
import { GameConfigError } from "./errors";
import { nextInt, seedRng, shuffle, type RngState } from "./rng";
import { emptyRunePool } from "./runes";
import { emptyTurnCounters } from "./turn-counters";
import {
  SEATS,
  cardInstanceId,
  opponentOf,
  type BattlefieldState,
  type CardDefinitionMap,
  type CardInstance,
  type CardInstanceId,
  type CardType,
  type GameState,
  type PlayerZones,
  type Seat,
} from "./types";

/** Card types each slot of the config accepts (103.2–103.5). */
const MAIN_DECK_TYPES: readonly CardType[] = ["unit", "gear", "spell"];

function checkDefinitions(seat: Seat, deck: DeckConfig, defs: CardDefinitionMap): void {
  const check = (defId: string, slot: string, allowed: readonly CardType[]) => {
    const def = defs[defId];
    if (!def) {
      throw new GameConfigError(
        "unknown_definition",
        `No definition for ${defId} (${seat} ${slot})`,
      );
    }
    if (!allowed.includes(def.type)) {
      throw new GameConfigError(
        "wrong_card_type",
        `${defId} is a ${def.type} and cannot be ${seat}'s ${slot}`,
      );
    }
  };
  check(deck.legend, "legend", ["legend"]);
  check(deck.champion, "champion", ["unit"]);
  for (const defId of deck.mainDeck) check(defId, "main deck card", MAIN_DECK_TYPES);
  for (const defId of deck.runeDeck) check(defId, "rune", ["rune"]);
  for (const defId of deck.battlefields) check(defId, "battlefield", ["battlefield"]);
  for (const defId of deck.sideLegends ?? []) check(defId, "side legend", ["legend"]);
  for (const defId of deck.collection ?? []) check(defId, "collection card", MAIN_DECK_TYPES);
}

/**
 * Build a Duel from a config: legends and champions in place (111, 112), one
 * battlefield per player drawn at random (487.4–487.5), both decks shuffled
 * (114), a random First Player (115) and 4 cards drawn each (116). The result
 * waits in the mulligan phase for the First Player (117). With
 * `config.setup === "interactive"` the match instead opens in the `battlefield`
 * phase: the players pick the battlefields, the coin toss winner chooses who
 * goes first (`chooseBattlefield`, `chooseTurnOrder`) and the draws come after.
 *
 * `rules` reach the opening draws; today only the built-in Burn Out can apply
 * there, since a new game has no replacement effect in its state.
 *
 * Throws a `ZodError` when the config's shape is wrong and a
 * `GameConfigError` when a definition is missing or of the wrong type.
 */
export function createGame(
  input: GameConfigInput,
  defs: CardDefinitionMap,
  rules: EngineRules = DEFAULT_RULES,
): GameState {
  const config = gameConfigSchema.parse(input);
  for (const seat of SEATS) checkDefinitions(seat, config.players[seat], defs);

  let rng: RngState = seedRng(config.seed);
  const draw = (bound: number) => {
    const result = nextInt(rng, bound);
    rng = result.rng;
    return result.value;
  };
  const shuffled = <T>(items: readonly T[]): T[] => {
    const result = shuffle(rng, items);
    rng = result.rng;
    return result.items;
  };

  // #606: an interactive setup leaves the battlefields, the First Player and the
  // opening draw to the players' intents (`chooseBattlefield`, `chooseTurnOrder`).
  const interactive = config.setup === "interactive";
  // 488.5: a series removes the battlefields used in earlier games.
  const options = {} as Record<Seat, string[]>;
  for (const seat of SEATS) {
    options[seat] = battlefieldOptions(config, seat);
    if (options[seat].length === 0) {
      throw new GameConfigError("no_battlefield_left", `${seat} has no battlefield left to choose`);
    }
  }
  // 487.4: each player puts in one of their battlefields, at random.
  const battlefieldDefs = {} as Record<Seat, string>;
  if (!interactive) {
    for (const seat of SEATS) {
      battlefieldDefs[seat] = options[seat][draw(options[seat].length)]!;
    }
  }
  // 114: the Main Deck and the Rune Deck are shuffled separately.
  const order = {} as Record<Seat, { main: string[]; runes: string[] }>;
  for (const seat of SEATS) {
    order[seat] = {
      main: shuffled(config.players[seat].mainDeck),
      runes: shuffled(config.players[seat].runeDeck),
    };
  }
  // 115: a fair random method picks the First Player; nobody chooses (auto setup).
  // Interactive: the toss runs once both battlefields are in (`chooseBattlefield`).
  // Practice may fix the First Player; the draw still happens so the rng stays aligned.
  const drawnFirstPlayer = interactive ? SEATS[0]! : SEATS[draw(SEATS.length)]!;
  const firstPlayer = config.firstPlayer ?? drawnFirstPlayer;

  // Every card of the match gets an instance id, but which number goes to which
  // card is a random permutation drawn last: an id says nothing about a card's
  // deck position, its decklist slot or its owner, so a hidden card's id never
  // reveals where it sits (128.3). Ids stay stable across runs of a seed.
  const slots: { defId: string; owner: Seat }[] = [];
  const slot = (defId: string, owner: Seat): number => slots.push({ defId, owner }) - 1;
  const layout = {} as Record<
    Seat,
    {
      legend: number;
      champion: number;
      main: number[];
      runes: number[];
      battlefield: number | null;
      sideLegends?: number[];
      collection?: number[];
    }
  >;
  for (const seat of SEATS) {
    const deck = config.players[seat];
    layout[seat] = {
      legend: slot(deck.legend, seat), // 111
      champion: slot(deck.champion, seat), // 112
      main: order[seat].main.map((defId) => slot(defId, seat)),
      runes: order[seat].runes.map((defId) => slot(defId, seat)),
      battlefield: interactive ? null : slot(battlefieldDefs[seat], seat),
      ...(deck.sideLegends === undefined
        ? {}
        : { sideLegends: deck.sideLegends.map((defId) => slot(defId, seat)) }),
      ...(deck.collection === undefined
        ? {}
        : { collection: deck.collection.map((defId) => slot(defId, seat)) }),
    };
  }
  const numbers = shuffled(slots.map((_, index) => index));
  const nextInstance = slots.length;
  const cards: Record<CardInstanceId, CardInstance> = {};
  const idOf = (index: number): CardInstanceId => {
    const id = cardInstanceId(`c${numbers[index]!}`);
    const { defId, owner } = slots[index]!;
    cards[id] = {
      id,
      defId,
      owner,
      controller: owner,
      exhausted: false,
      damage: 0,
      damageBy: {},
      lastDamage: null,
    };
    return id;
  };

  const players = {} as Record<Seat, PlayerZones>;
  for (const seat of SEATS) {
    const at = layout[seat];
    players[seat] = {
      legendZone: [idOf(at.legend)],
      championZone: [idOf(at.champion)],
      mainDeck: at.main.map(idOf),
      runeDeck: at.runes.map(idOf),
      ...(at.sideLegends === undefined ? {} : { sideLegends: at.sideLegends.map(idOf) }),
      ...(at.collection === undefined ? {} : { collection: at.collection.map(idOf) }),
      hand: [],
      trash: [],
      banishment: [],
      base: [],
      points: 0,
    };
  }
  // 113, 487.5: the chosen battlefields enter the Battlefield Zone together.
  // The card's `controller` is just its owner; who controls the battlefield is
  // `BattlefieldState.controller`, and every battlefield starts uncontrolled,
  // not Contested and open (170.11.c).
  // Interactive: they enter when both picks are revealed (`chooseBattlefield`).
  const battlefields: BattlefieldState[] = (interactive ? [] : SEATS).map((seat) => ({
    card: idOf(layout[seat].battlefield!),
    owner: seat,
    controller: null,
    contestedBy: null,
    units: [],
    gear: [],
    facedown: null,
    staged: { showdown: false, combat: false },
  }));

  const initial: GameState = {
    seq: 0,
    rng,
    nextInstance,
    cards,
    players,
    battlefields,
    chain: { items: [], priority: null, passes: [] },
    pendingTasks: [],
    pendingDecision: null,
    resolving: false,
    runePools: { p1: emptyRunePool(), p2: emptyRunePool() },
    turn: {
      number: 0,
      turnPlayer: firstPlayer,
      firstPlayer,
      phase: interactive ? "battlefield" : "mulligan",
      step: null,
      mulliganPending: interactive ? { p1: false, p2: false } : { p1: true, p2: true },
      turnsStarted: { p1: 0, p2: 0 },
    },
    status: { kind: "setup" },
    victoryScore: DUEL_VICTORY_SCORE,
    // 343.2: the match starts in a Neutral State; nothing is Staged or Scored.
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
    ...(interactive
      ? {
          setup: {
            options,
            picks: { p1: null, p2: null },
            picked: { p1: false, p2: false },
            coinWinner: null,
            ...(config.firstPlayer ? { forcedFirst: config.firstPlayer } : {}),
            ...(config.turnOrderChooser ? { turnOrderChooser: config.turnOrderChooser } : {}),
          },
        }
      : {}),
  };

  if (interactive) return produce(initial, () => {});

  // 116: each player draws 4, in turn order.
  return produce(initial, (draft) => {
    for (const seat of [firstPlayer, opponentOf(firstPlayer)]) {
      drawCards(draft, seat, OPENING_HAND_SIZE, rules);
    }
  });
}
