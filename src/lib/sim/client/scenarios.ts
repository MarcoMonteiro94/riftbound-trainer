/**
 * Named scenarios: a config plus an intent prefix over the synthetic test
 * decks, so tests and E2E runs (`?scenario=<id>`) start from a known state.
 * The prefix is the controller's baseline: undo stops there.
 */

import {
  findCatalogCard,
  starterMatchSetup,
  toCardDefinition,
  withTokenDefinitions,
} from "@/lib/sim/cards";
import type {
  CardDefinition,
  CardDefinitionMap,
  GameConfigInput,
  GameState,
  IntentInput,
  Seat,
} from "@/lib/sim/engine";
import {
  DECK_A,
  DECK_B,
  DECK_DEFS,
  ORDER_ITEMS_DEFS,
  duelConfig,
  withSpells,
} from "./fixtures/decks";
import { BASE_CROWD_CONFIG, BASE_CROWD_DEFS } from "./fixtures/base-crowd";
import {
  CROWDED_FIELD_CONFIG,
  CROWDED_FIELD_DEFS,
  CROWDED_FIELD_INTENTS,
} from "./fixtures/crowded-field";
import { BASE_UNITS_CONFIG, BASE_UNITS_DEFS } from "./fixtures/base-units";
import { BASE_FAN_CONFIG, BASE_FAN_DEFS } from "./fixtures/base-fan";
import {
  RECYCLE_1336_CONFIG,
  RECYCLE_1336_DEFS,
  RECYCLE_1336_IDS,
  RECYCLE_1336_VIEWER,
  recycle1336Parts,
  recycleRunesIntents,
  type Recycle1336Id,
} from "./fixtures/recycle-runes-1336";
import {
  BASE_GEAR_1337_CONFIG,
  BASE_GEAR_1337_DEFS,
  BASE_GEAR_1337_INTENTS,
} from "./fixtures/base-gear-1337";
import {
  UNIT_GEAR_1342_CONFIG,
  UNIT_GEAR_1342_DEFS,
  UNIT_GEAR_1342_INTENTS,
} from "./fixtures/unit-gear-1342";
import { createMatchController, type MatchController } from "./match-controller";
import { MAIN_BUTTON_FULL, MAIN_BUTTON_FULL_DEFS } from "./fixtures/main-button-full";
import { FALLING_STAR } from "@/lib/sim/scripts/cards/falling-star";
import { DISINTEGRATE } from "@/lib/sim/scripts/cards/disintegrate";
import { ROCKET_BARRAGE } from "@/lib/sim/scripts/cards/rocket-barrage";

export interface Scenario {
  readonly description: string;
  readonly config: GameConfigInput;
  readonly defs: CardDefinitionMap;
  readonly viewer: Seat;
  readonly intents: readonly IntentInput[];
  /** #768: starts with "Auto resolve" on (the toggle's default in a match). */
  readonly autoResolveTriggers?: true;
  /** #1295: ready state used as the controller baseline (no intent prefix replay). */
  readonly baselineState?: GameState;
}

/** Seed 7: p1 is the First Player. */
const SEED = 7;

const KEEP_BOTH_AND_START: readonly IntentInput[] = [
  { type: "mulligan", seat: "p1", cardIds: [] },
  { type: "mulligan", seat: "p2", cardIds: [] },
  { type: "startGame", seat: "p1" },
];

/** Deck A for p2 with the 1-cost units swapped for the 5-cost one, so the opening hand holds both. */
const MAIN_THREE_RUNES: GameConfigInput = {
  ...duelConfig(SEED),
  players: {
    p1: DECK_B,
    p2: { ...DECK_A, mainDeck: DECK_A.mainDeck.map((id) => (id === "a-unit-1" ? "a-unit-6" : id)) },
  },
};

/** `MAIN_THREE_RUNES` with only Calm runes, so p2's Calm [C] of Accelerate is payable on turn 2. */
const ACCELERATE: GameConfigInput = {
  ...MAIN_THREE_RUNES,
  players: {
    p1: DECK_B,
    p2: {
      ...DECK_A,
      mainDeck: DECK_A.mainDeck.map((id) => (id === "a-unit-1" ? "a-unit-6" : id)),
      runeDeck: DECK_A.runeDeck.map(() => "a-rune-calm"),
    },
  },
};

/** `MAIN_THREE_RUNES` with Fury and Calm runes on p2's Base (2 Calm, 1 Fury), to choose which pay. */
const MAIN_TWO_DOMAINS: GameConfigInput = {
  ...MAIN_THREE_RUNES,
  players: {
    p1: DECK_B,
    p2: {
      ...MAIN_THREE_RUNES.players.p2,
      runeDeck: [...Array<string>(10).fill("a-rune-fury"), ...Array<string>(2).fill("a-rune-calm")],
    },
  },
};

/**
 * p2's opening hand (seed 7, turn 2): Irelia - Graceful (played for free on
 * board by the intent prefix) and a 2-Energy spell that chooses a unit, so
 * playing the spell asks which cost component Irelia's discount reduces.
 */
const IRELIA_SCENARIO = {
  ...toCardDefinition(findCatalogCard("Irelia - Graceful")!),
  energyCost: 0,
  powerCost: [],
};
const IRELIA_BOLT: CardDefinition = {
  id: "a-irelia-bolt",
  name: "a-irelia-bolt",
  type: "spell",
  domains: ["fury"],
  energyCost: 2,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [{ kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" }],
  },
};
const IRELIA_DISCOUNT: GameConfigInput = {
  ...duelConfig(7),
  players: {
    p1: DECK_B,
    p2: {
      ...DECK_A,
      mainDeck: Array.from({ length: 40 }, (_, index) =>
        index % 2 === 0 ? IRELIA_SCENARIO.id : IRELIA_BOLT.id,
      ),
    },
  },
};

/** Diana - Scorn of the Moon as p1's Legend (#617): [Reaction] [E]: Add 1 Energy, spendable only in showdowns. */
const DIANA_LEGEND = toCardDefinition(findCatalogCard("Diana - Scorn of the Moon")!);
const DIANA_LEGEND_CONFIG: GameConfigInput = {
  ...duelConfig(SEED),
  players: { p1: { ...DECK_A, legend: DIANA_LEGEND.id }, p2: DECK_B },
};

/** Akali as p1's Legend and a deck of Akali - Deadly Weapon (#617): Empower on the Legend and on the unit. */
const AKALI_LEGEND = toCardDefinition(findCatalogCard("Akali - Rogue Assassin")!);
const AKALI_UNIT = toCardDefinition(findCatalogCard("Akali - Deadly Weapon")!);
const AKALI_EMPOWER: GameConfigInput = {
  ...duelConfig(SEED),
  players: {
    p1: {
      ...DECK_A,
      legend: AKALI_LEGEND.id,
      mainDeck: Array.from({ length: 40 }, () => AKALI_UNIT.id),
    },
    p2: DECK_B,
  },
};

const NOXUS_HOPEFUL = toCardDefinition(findCatalogCard("Noxus Hopeful")!);
const LEGION_DISCOUNT: GameConfigInput = {
  ...MAIN_THREE_RUNES,
  players: {
    p1: DECK_B,
    p2: {
      ...DECK_A,
      mainDeck: DECK_A.mainDeck.map((id) => (id === "a-unit-2" ? NOXUS_HOPEFUL.id : id)),
    },
  },
};

/** A spell of cost 2 that Flows for 1: played once from the hand, then again from the Trash (829). */
const FLOW_SPELL: CardDefinition = {
  id: "a-flow",
  name: "a-flow",
  type: "spell",
  domains: ["fury"],
  energyCost: 2,
  powerCost: [],
  tags: [],
  keywords: [{ id: "flow", value: { energy: 1 } }],
};
const FLOW_FROM_TRASH: GameConfigInput = {
  ...MAIN_THREE_RUNES,
  players: { p1: DECK_B, p2: withSpells(DECK_A, FLOW_SPELL.id) },
};

/**
 * Falling Star (#619): the real card name/art, with the script's effect and a
 * free cost so the board test can play it on turn 5. "Deal 3 to a unit. Deal 3
 * to a unit." (errata oficial) chooses both targets while playing the spell
 * (355.6) and resolves both Deals in one chain item.
 */
const FALLING_STAR_DEF: CardDefinition = {
  ...toCardDefinition(findCatalogCard("Falling Star")!),
  id: "a-falling-star",
  energyCost: 0,
  powerCost: [],
  effect: FALLING_STAR.effect,
};
const FALLING_STAR_DEFS: CardDefinitionMap = {
  ...DECK_DEFS,
  [FALLING_STAR_DEF.id]: FALLING_STAR_DEF,
};

const BASE_P1 = { kind: "base", seat: "p1" } as const;
const BASE_P2 = { kind: "base", seat: "p2" } as const;
const PAY_C78_C79 = [
  { runeId: "c78", ability: "exhaust" },
  { runeId: "c79", ability: "exhaust" },
] as const;

/** Two Equipment from the catalog in hand: Guardian Angel and Protector's Shield (+1 Might). */
const GUARDIAN_ANGEL_DEF = {
  ...toCardDefinition(findCatalogCard("Guardian Angel")!),
  id: "a-gear",
};
const PROTECTORS_SHIELD_DEF = {
  ...toCardDefinition(findCatalogCard("Protector's Shield")!),
  id: "a-spell",
};
const ORDER_RUNE_DEF = {
  ...toCardDefinition(findCatalogCard("Order Rune")!),
  id: "a-rune-fury",
};
const EQUIPMENT_DEFS: CardDefinitionMap = {
  ...DECK_DEFS,
  "a-gear": GUARDIAN_ANGEL_DEF,
  "a-spell": PROTECTORS_SHIELD_DEF,
  "a-rune-fury": ORDER_RUNE_DEF,
};

/** Azir - Emperor of the Sands as p1's legend (#753): his Sand Soldiers have [Weaponmaster]. */
const AZIR_LEGEND_DEF = {
  ...toCardDefinition(findCatalogCard("Azir - Emperor of the Sands")!),
  id: "a-legend",
};

/** p1's turn 5 with two ready units, Guardian Angel and Protector's Shield in hand and ready runes. */
const EQUIPMENT_INTENTS: readonly IntentInput[] = [
  ...KEEP_BOTH_AND_START,
  { type: "playCard", seat: "p1", cardId: "c70", location: BASE_P1, payWith: [...PAY_C78_C79] },
  { type: "endTurn", seat: "p1" },
  { type: "endTurn", seat: "p2" },
  { type: "playCard", seat: "p1", cardId: "c71", location: BASE_P1, payWith: [...PAY_C78_C79] },
  { type: "endTurn", seat: "p1" },
  { type: "endTurn", seat: "p2" },
];

/**
 * Turnos 1 a 4: p1 joga uma a-unit-2 (2 Might); p2 joga duas b-unit-1
 * (2 Might cada) e, no turno 4, move as duas para b-bf-3 e a conquista. No
 * turno 5 p1 joga outra a-unit-2, que entra exausta. Os ids dependem da seed e
 * da ordem exata destes intents.
 */
const OPPONENT_HOLDS_A_BATTLEFIELD: readonly IntentInput[] = [
  ...KEEP_BOTH_AND_START,
  { type: "playCard", seat: "p1", cardId: "c70", location: BASE_P1, payWith: [...PAY_C78_C79] },
  { type: "endTurn", seat: "p1" },
  {
    type: "playCard",
    seat: "p2",
    cardId: "c75",
    location: BASE_P2,
    payWith: [{ runeId: "c84", ability: "exhaust" }],
  },
  {
    type: "playCard",
    seat: "p2",
    cardId: "c76",
    location: BASE_P2,
    payWith: [{ runeId: "c85", ability: "exhaust" }],
  },
  { type: "endTurn", seat: "p2" },
  { type: "endTurn", seat: "p1" },
  {
    type: "standardMove",
    seat: "p2",
    unitIds: ["c90", "c93"],
    destination: { kind: "battlefield", id: "c5" },
  },
  { type: "passFocus", seat: "p2" },
  { type: "passFocus", seat: "p1" },
  { type: "endTurn", seat: "p2" },
  { type: "playCard", seat: "p1", cardId: "c71", location: BASE_P1, payWith: [...PAY_C78_C79] },
];

/** Deck B for p2 with only Mind runes, so its Chosen Champion (2 and [Mind]) is affordable on turn 2. */
const CHAMPION_READY: GameConfigInput = {
  ...duelConfig(SEED),
  players: {
    p1: DECK_A,
    p2: { ...DECK_B, runeDeck: DECK_B.runeDeck.map(() => "b-rune-mind") },
  },
};

/** Seed 7 with p1's (or p2's) spells swapped for a decision spell of the fixtures. */
const spellsConfig = (seat: Seat, spell: string): GameConfigInput => {
  const base = duelConfig(SEED);
  const deck = seat === "p1" ? DECK_A : DECK_B;
  return { ...base, players: { ...base.players, [seat]: withSpells(deck, spell) } };
};

/**
 * p1 plays the spell c73 paying 2 Energy (c78, c79 exhausted; the Energy left
 * in the pool is what a "pay any amount" can spend) and both pass, so it
 * resolves and asks its decision.
 */
const P1_RESOLVES_C73: readonly IntentInput[] = [
  ...KEEP_BOTH_AND_START,
  { type: "playCard", seat: "p1", cardId: "c73", payWith: [...PAY_C78_C79] },
  { type: "passPriority", seat: "p1" },
  { type: "passPriority", seat: "p2" },
];

/** Deck A for p1 with Blood Rush swapped for Flash, so three spells stack on turn 1. */
const CHAIN_STACK: GameConfigInput = {
  ...duelConfig(SEED),
  players: {
    p1: {
      ...DECK_A,
      mainDeck: DECK_A.mainDeck.map((id) => (id === "a-spell" ? "a-reaction" : id)),
    },
    p2: DECK_B,
  },
};

/** A decision scenario: p1's spells are `spell` and the viewer is p1. */
const decisionScenario = (
  description: string,
  seat: Seat,
  spell: string,
  intents: readonly IntentInput[],
  defs: CardDefinitionMap = DECK_DEFS,
): Scenario => ({
  description,
  config: spellsConfig(seat, spell),
  defs,
  viewer: "p1",
  intents,
});

/**
 * Annie × Garen with the real starters (seed 31): p1 played Pouty Poro on turn
 * 1 and moved it to Windswept Hillock on turn 3; p2 played First Mate on turn 2
 * and moved it to Trifarian War Camp on turn 4. p1 is in turn 5's Main Phase
 * with 6 ready runes and Incinerate in hand; both units sit at battlefields, so
 * casting Incinerate asks which one to target and the enemy First Mate (3 Might)
 * survives the 2 damage.
 */
const INCINERATE_SETUP = starterMatchSetup(31);
const INCINERATE: GameConfigInput = INCINERATE_SETUP.config;
const INCINERATE_DEFS: CardDefinitionMap = INCINERATE_SETUP.defs;
/** p1's 6 runes at the Base in turn 5 of the Incinerate match (#640). */
const INCINERATE_RUNES = ["c118", "c119", "c138", "c139", "c148", "c149"] as const;

const INCINERATE_INTENTS: readonly IntentInput[] = [
  { type: "mulligan", seat: "p1", cardIds: [] },
  { type: "mulligan", seat: "p2", cardIds: [] },
  { type: "startGame", seat: "p1" },
  // Turn 1: p1 plays Pouty Poro at the Base.
  {
    type: "playCard",
    seat: "p1",
    cardId: "c112",
    location: { kind: "base", seat: "p1" },
    payWith: [
      { runeId: "c118", ability: "exhaust" },
      { runeId: "c119", ability: "exhaust" },
    ],
  },
  { type: "endTurn", seat: "p1" },
  // Annie - Dark Child's end-of-turn trigger: choose no exhausted runes, both pass.
  { type: "decide", seat: "p1", decisionId: "dc126", answer: [] },
  { type: "passPriority", seat: "p1" },
  { type: "passPriority", seat: "p2" },
  // Turn 2: p2 plays First Mate at the Base (its play trigger chooses as it goes on the chain).
  {
    type: "playCard",
    seat: "p2",
    cardId: "c115",
    location: { kind: "base", seat: "p2" },
    payWith: [
      { runeId: "c127", ability: "exhaust" },
      { runeId: "c128", ability: "exhaust" },
      { runeId: "c129", ability: "exhaust" },
    ],
  },
  // The only other unit is p1's Pouty Poro: p2 declines to pay its Deflect.
  { type: "decide", seat: "p2", decisionId: "dc137", answer: false },
  { type: "endTurn", seat: "p2" },
  // Turn 3: p1 moves Pouty Poro to Windswept Hillock and passes the Showdown.
  {
    type: "standardMove",
    seat: "p1",
    unitIds: ["c123"],
    destination: { kind: "battlefield", id: "c99" },
  },
  { type: "passFocus", seat: "p1" },
  { type: "passFocus", seat: "p2" },
  { type: "endTurn", seat: "p1" },
  { type: "passPriority", seat: "p1" },
  { type: "passPriority", seat: "p2" },
  // Turn 4: p2 moves First Mate to Trifarian War Camp and passes the Showdown.
  {
    type: "standardMove",
    seat: "p2",
    unitIds: ["c133"],
    destination: { kind: "battlefield", id: "c33" },
  },
  { type: "passFocus", seat: "p2" },
  { type: "passFocus", seat: "p1" },
  { type: "endTurn", seat: "p2" },
];

/**
 * Disintegrate with the real printed name and script, free to play on turn 5
 * like Falling Star (#619): the two friendly units are on a battlefield and
 * the opponent has none, so every legal target is friendly (#735).
 */
const DISINTEGRATE_DEF: CardDefinition = {
  ...toCardDefinition(findCatalogCard("Disintegrate")!),
  id: "a-disintegrate",
  energyCost: 0,
  powerCost: [],
  effect: DISINTEGRATE.effect,
};
const DISINTEGRATE_DEFS: CardDefinitionMap = {
  ...DECK_DEFS,
  [DISINTEGRATE_DEF.id]: DISINTEGRATE_DEF,
};

/** Turn 5 of `two-units` with both friendly units moved to a battlefield, ready for Disintegrate. */
const DISINTEGRATE_FRIENDLIES_INTENTS: readonly IntentInput[] = [
  ...EQUIPMENT_INTENTS,
  {
    type: "standardMove",
    seat: "p1",
    unitIds: ["c83", "c93"],
    destination: { kind: "battlefield", id: "c5" },
  },
  { type: "passFocus", seat: "p1" },
  { type: "passFocus", seat: "p2" },
];

/**
 * Rocket Barrage (#741) with the real name, text and script, free to play, and
 * a free Recurve Bow: the only legal mode is "Kill a gear" on p1's own gear
 * (no unit in a base), which the engine picks on its own. The printed [Repeat]
 * (4 Energy and [Mind]) is not payable, as in the report.
 */
const ROCKET_BARRAGE_DEF: CardDefinition = {
  ...toCardDefinition(findCatalogCard("Rocket Barrage")!),
  id: "a-rocket-barrage",
  energyCost: 0,
  powerCost: [],
  effect: ROCKET_BARRAGE.effect,
};
const RECURVE_BOW_DEF: CardDefinition = {
  ...toCardDefinition(findCatalogCard("Recurve Bow")!),
  id: "a-gear",
  energyCost: 0,
  powerCost: [],
};
const ROCKET_BARRAGE_DEFS: CardDefinitionMap = {
  ...EQUIPMENT_DEFS,
  [ROCKET_BARRAGE_DEF.id]: ROCKET_BARRAGE_DEF,
  "a-gear": RECURVE_BOW_DEF,
};

/** Turn 5 with both p1 units on a battlefield (no unit in a base) and the free Recurve Bow in p1's base. */
const ROCKET_BARRAGE_INTENTS: readonly IntentInput[] = [
  ...DISINTEGRATE_FRIENDLIES_INTENTS,
  { type: "playCard", seat: "p1", cardId: "c99", location: BASE_P1, payWith: [] },
];

/**
 * Real printed names for the synthetic fixture deck, for the scenarios used in
 * visual review: the board shows the catalogue art and rules text instead of
 * text-only fixture tiles. The effects and ids stay the fixtures'.
 */
const SCENIC_NAMES: Readonly<Record<string, string>> = {
  "a-legend": "Annie - Dark Child",
  "a-champion": "Vi - Destructive",
  "a-unit-1": "Daring Poro",
  "a-unit-2": "Pouty Poro",
  "a-unit-3": "Vi - Destructive",
  "a-unit-5": "Shadow Watcher",
  "a-gear": "Doran's Shield",
  "a-spell": "Blood Rush",
  "a-reaction": "Flash",
  "a-action": "Sabotage",
  "a-may-draw": "Traveling Merchant",
  "a-unit-6": "Shen - Scourge of Shadows",
  "a-rune-fury": "Fury Rune",
  "a-rune-calm": "Calm Rune",
  "a-bf-1": "Windswept Hillock",
  "a-bf-2": "Trifarian War Camp",
  "a-bf-3": "Grove of the God-Willow",
  "b-legend": "Garen - Might of Demacia",
  "b-champion": "Ahri - Inquisitive",
  "b-unit-1": "Brutal Hunter",
  "b-unit-3": "Apprentice Mage",
  "b-unit-4": "Nidalee - Cat Form",
  "b-gear": "Ancient Henge",
  "b-spell": "Convergent Mutation",
  "b-action": "Bullet Time",
  "b-reaction": "Stupefy",
  "b-unit-2": "Keeper of Masks",
  "b-unit-5": "Jayce - Hammer in Hand",
  "b-rune-mind": "Mind Rune",
  "b-rune-body": "Body Rune",
  "b-bf-1": "Altar to Unity",
  "b-bf-2": "Void Gate",
  "b-bf-3": "Navori Fighting Pit",
};

const SCENIC_DEFS: CardDefinitionMap = Object.fromEntries(
  Object.entries(DECK_DEFS).map(([id, def]) => [
    id,
    SCENIC_NAMES[id] === undefined ? def : { ...def, name: SCENIC_NAMES[id]! },
  ]),
);

/** Catálogo real sob um id sintético dos decks de fixture (os scripts entram pelo nome). */
const realCard = (
  name: string,
  id: string,
  patch: Partial<CardDefinition> = {},
): CardDefinition => ({
  ...toCardDefinition(findCatalogCard(name)!),
  id,
  ...patch,
});

/** Turn 3, p1's Main Phase: a-unit-2 (c83) holds the battlefield c5, p1 has two ready runes. */
const HOLD_BATTLEFIELD_T3: readonly IntentInput[] = [
  ...KEEP_BOTH_AND_START,
  { type: "playCard", seat: "p1", cardId: "c70", location: BASE_P1, payWith: [...PAY_C78_C79] },
  { type: "endTurn", seat: "p1" },
  { type: "endTurn", seat: "p2" },
  {
    type: "standardMove",
    seat: "p1",
    unitIds: ["c83"],
    destination: { kind: "battlefield", id: "c5" },
  },
  { type: "passFocus", seat: "p1" },
  { type: "passFocus", seat: "p2" },
];

/** p2's runes are Calm, so Defy's [Calm] is payable. */
const P2_CALM_RUNES: GameConfigInput = {
  ...duelConfig(SEED),
  players: { p1: DECK_A, p2: { ...DECK_B, runeDeck: DECK_B.runeDeck.map(() => "a-rune-calm") } },
};

export const SCENARIO_IDS = [
  "opening",
  "main-phase",
  "opponent-turn",
  "spell-on-chain",
  "chain-stack",
  "showdown",
  "main-three-runes",
  "main-two-domains",
  "legion-discount",
  "two-units",
  "quick-draw",
  "equipment",
  "azir-weaponmaster",
  "azir-auto-768",
  "occupied-battlefield",
  "assign-damage",
  "assign-damage-crowd",
  "champion-ready",
  "flow-from-trash",
  "decision-yes-no",
  "abandoned-hall",
  "screenshot-combat",
  "screenshot-decision",
  "replacement-enter-ready",
  "replacement-order",
  "accelerate",
  "decision-choose-mode",
  "repeat-modes",
  "decision-choose-number",
  "decision-choose-name",
  "decision-fallback",
  "decision-opponent",
  "decision-choose-objects",
  "decision-targets-own-field",
  "decision-targets-opponent-field",
  "decision-targets-both-field",
  "decision-targets-battlefield",
  "decision-order-items",
  "trigger-order-742",
  "trigger-order-748",
  "two-trigger-lines-748",
  "decision-distribute",
  "decision-choose-location",
  "decision-top-or-bottom",
  "decision-choose-option",
  "decision-choose-player",
  "decision-look-top",
  "restricted-pool",
  "incinerate",
  "disintegrate-friendlies",
  "rocket-barrage-own-gear",
  "falling-star",
  "annie-ready-runes",
  "annie-ready-runes-late",
  "base-crowd-755",
  "base-units-761",
  "base-fan-1244",
  "base-fan-1244-middle",
  "base-fan-1244-last",
  "crowded-field-1078",
  "main-button-full-1295",
  "irelia-discount",
  "large-hand",
  "hidden-card",
  "gear-combat",
  "diana-legend",
  "akali-empower",
  "tideturner-gust",
  "hidden-astral-heron",
  "hall-discipline-defy",
  "discipline-response",
  "guardian-angel",
  "base-gear-1337",
  "unit-gear-1342",
  ...RECYCLE_1336_IDS,
] as const;
export type ScenarioId = (typeof SCENARIO_IDS)[number];

const ASSIGN_DAMAGE_INTENTS: readonly IntentInput[] = [
  ...OPPONENT_HOLDS_A_BATTLEFIELD,
  {
    type: "standardMove",
    seat: "p1",
    unitIds: ["c83"],
    destination: { kind: "battlefield", id: "c5" },
  },
  { type: "passFocus", seat: "p1" },
  { type: "passFocus", seat: "p2" },
];

/**
 * #683: p2's units cost nothing, so p2 plays four on turn 2 and holds c5 with all of them;
 * p1 attacks with c83 and assigns 2 damage among four enemy units (a crowded damage sheet).
 */
const CROWD_DEFS: CardDefinitionMap = Object.fromEntries(
  Object.entries(SCENIC_DEFS).map(([id, def]) => [
    id,
    id.startsWith("b-unit") ? { ...def, energyCost: 0, powerCost: [] } : def,
  ]),
);

const ASSIGN_DAMAGE_CROWD_INTENTS: readonly IntentInput[] = [
  ...KEEP_BOTH_AND_START,
  { type: "playCard", seat: "p1", cardId: "c70", location: BASE_P1, payWith: [...PAY_C78_C79] },
  { type: "endTurn", seat: "p1" },
  ...["c74", "c75", "c76", "c77"].map((cardId) => ({
    type: "playCard" as const,
    seat: "p2" as const,
    cardId,
    location: BASE_P2,
  })),
  { type: "endTurn", seat: "p2" },
  { type: "endTurn", seat: "p1" },
  {
    type: "standardMove",
    seat: "p2",
    unitIds: ["c90", "c93", "c96", "c99"],
    destination: { kind: "battlefield", id: "c5" },
  },
  { type: "passFocus", seat: "p2" },
  { type: "passFocus", seat: "p1" },
  { type: "endTurn", seat: "p2" },
  {
    type: "standardMove",
    seat: "p1",
    unitIds: ["c83"],
    destination: { kind: "battlefield", id: "c5" },
  },
  { type: "passFocus", seat: "p1" },
  { type: "passFocus", seat: "p2" },
];

/** Long Sword for the gear scenario: free to play, so p1 attaches it on turn 5 (#618). */
const LONG_SWORD: CardDefinition = {
  ...toCardDefinition(findCatalogCard("Long Sword")!),
  id: "long-sword",
  energyCost: 0,
  powerCost: [],
  mightBonus: 2,
};

/**
 * Turn 5 of `OPPONENT_HOLDS_A_BATTLEFIELD`, with p1's spells swapped for Long
 * Sword: p1 plays Doran's Shield (c109, left unattached at the Base), attaches
 * a Long Sword (c112) to c83 by Quick-Draw and attacks p2's battlefield c5
 * with it. Combat, p1 holds Focus.
 */
const GEAR_COMBAT_INTENTS: readonly IntentInput[] = [
  ...OPPONENT_HOLDS_A_BATTLEFIELD,
  {
    type: "playCard",
    seat: "p1",
    cardId: "c103",
    payWith: [{ runeId: "c94", ability: "exhaust" }],
  },
  { type: "playCard", seat: "p1", cardId: "c72" },
  { type: "decide", seat: "p1", decisionId: "dc115", answer: ["c83"] },
  { type: "passPriority", seat: "p1" },
  { type: "passPriority", seat: "p2" },
  {
    type: "standardMove",
    seat: "p1",
    unitIds: ["c83"],
    destination: { kind: "battlefield", id: "c5" },
  },
];

/**
 * Guardian Angel (#632): turn 5 of `OPPONENT_HOLDS_A_BATTLEFIELD`; p1 plays
 * Guardian Angel, equips it to the ready unit c83, moves it to the contested
 * battlefield and both pass Focus, reaching the Combat Damage Step with c83
 * equipped and p2's two units defending.
 */
const GUARDIAN_ANGEL_INTENTS: readonly IntentInput[] = [
  ...OPPONENT_HOLDS_A_BATTLEFIELD,
  {
    type: "playCard",
    seat: "p1",
    cardId: "c103",
    location: BASE_P1,
    payWith: [
      { runeId: "c94", ability: "exhaust" },
      { runeId: "c95", ability: "exhaust" },
    ],
  },
  {
    type: "activateAbility",
    seat: "p1",
    sourceId: "c109",
    abilityId: "kw:equip:0",
    payWith: [{ runeId: "c101", ability: "recycle" }],
  },
  { type: "decide", seat: "p1", decisionId: "dc110", answer: ["c83"] },
  { type: "passPriority", seat: "p1" },
  { type: "passPriority", seat: "p2" },
  {
    type: "standardMove",
    seat: "p1",
    unitIds: ["c83"],
    destination: { kind: "battlefield", id: "c5" },
  },
  { type: "passFocus", seat: "p1" },
  { type: "passFocus", seat: "p2" },
];

const RECYCLE_1336_SCENARIOS = Object.fromEntries(
  RECYCLE_1336_IDS.map((id) => {
    const { count, side } = recycle1336Parts(id as Recycle1336Id);
    return [
      id,
      {
        description: `#1336: ${count} Fury runes, Rune Probe in hand and a Showdown open at the ${side} battlefield.`,
        config: RECYCLE_1336_CONFIG,
        defs: RECYCLE_1336_DEFS,
        viewer: RECYCLE_1336_VIEWER,
        intents: recycleRunesIntents(count, side),
      },
    ];
  }),
) as unknown as Readonly<Record<Recycle1336Id, Scenario>>;

/** #1309: a 0-cost spell that resolves asking for up to 2 units on a battlefield. */
const FIELD_CHOICE_DEF: CardDefinition = {
  id: "a-exhaust-field",
  name: "a-exhaust-field",
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield" },
        count: { upTo: 2 },
        bind: "t",
      },
      { kind: "exhaust", target: { bound: "t" } },
    ],
  },
};
const FIELD_CHOICE_DEFS: CardDefinitionMap = {
  ...DECK_DEFS,
  [FIELD_CHOICE_DEF.id]: FIELD_CHOICE_DEF,
};
const FIELD_BATTLEFIELD_DEF: CardDefinition = {
  id: "a-choose-battlefield",
  name: "a-choose-battlefield",
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "battlefield" }, count: { exact: 1 }, bind: "t" },
      { kind: "draw", amount: 1 },
    ],
  },
};
const FIELD_BATTLEFIELD_DEFS: CardDefinitionMap = {
  ...DECK_DEFS,
  [FIELD_BATTLEFIELD_DEF.id]: FIELD_BATTLEFIELD_DEF,
};
const OWN_FIELD_INTENTS: readonly IntentInput[] = [
  ...KEEP_BOTH_AND_START,
  { type: "playCard", seat: "p1", cardId: "c70", location: BASE_P1, payWith: [...PAY_C78_C79] },
  { type: "endTurn", seat: "p1" },
  {
    type: "playCard",
    seat: "p2",
    cardId: "c75",
    location: BASE_P2,
    payWith: [{ runeId: "c84", ability: "exhaust" }],
  },
  { type: "endTurn", seat: "p2" },
  { type: "endTurn", seat: "p1" },
  { type: "endTurn", seat: "p2" },
  {
    type: "standardMove",
    seat: "p1",
    unitIds: ["c83"],
    destination: { kind: "battlefield", id: "c28" },
  },
  { type: "passFocus", seat: "p1" },
  { type: "passFocus", seat: "p2" },
  { type: "playCard", seat: "p1", cardId: "c73" },
];
const OPPONENT_FIELD_INTENTS: readonly IntentInput[] = [
  ...KEEP_BOTH_AND_START,
  { type: "playCard", seat: "p1", cardId: "c70", location: BASE_P1, payWith: [...PAY_C78_C79] },
  { type: "endTurn", seat: "p1" },
  {
    type: "playCard",
    seat: "p2",
    cardId: "c75",
    location: BASE_P2,
    payWith: [{ runeId: "c84", ability: "exhaust" }],
  },
  {
    type: "playCard",
    seat: "p2",
    cardId: "c76",
    location: BASE_P2,
    payWith: [{ runeId: "c85", ability: "exhaust" }],
  },
  { type: "endTurn", seat: "p2" },
  { type: "endTurn", seat: "p1" },
  {
    type: "standardMove",
    seat: "p2",
    unitIds: ["c90"],
    destination: { kind: "battlefield", id: "c5" },
  },
  { type: "passFocus", seat: "p2" },
  { type: "passFocus", seat: "p1" },
  { type: "endTurn", seat: "p2" },
  { type: "playCard", seat: "p1", cardId: "c71", location: BASE_P1, payWith: [...PAY_C78_C79] },
  { type: "playCard", seat: "p1", cardId: "c73" },
];
const BOTH_FIELD_INTENTS: readonly IntentInput[] = [
  ...KEEP_BOTH_AND_START,
  { type: "playCard", seat: "p1", cardId: "c70", location: BASE_P1, payWith: [...PAY_C78_C79] },
  { type: "endTurn", seat: "p1" },
  {
    type: "playCard",
    seat: "p2",
    cardId: "c75",
    location: BASE_P2,
    payWith: [{ runeId: "c84", ability: "exhaust" }],
  },
  {
    type: "playCard",
    seat: "p2",
    cardId: "c76",
    location: BASE_P2,
    payWith: [{ runeId: "c85", ability: "exhaust" }],
  },
  { type: "endTurn", seat: "p2" },
  { type: "endTurn", seat: "p1" },
  {
    type: "standardMove",
    seat: "p2",
    unitIds: ["c90"],
    destination: { kind: "battlefield", id: "c5" },
  },
  { type: "passFocus", seat: "p2" },
  { type: "passFocus", seat: "p1" },
  { type: "endTurn", seat: "p2" },
  { type: "playCard", seat: "p1", cardId: "c71", location: BASE_P1, payWith: [...PAY_C78_C79] },
  {
    type: "standardMove",
    seat: "p1",
    unitIds: ["c83"],
    destination: { kind: "battlefield", id: "c28" },
  },
  { type: "passFocus", seat: "p1" },
  { type: "passFocus", seat: "p2" },
  { type: "playCard", seat: "p1", cardId: "c73" },
];

export const SCENARIOS: Readonly<Record<ScenarioId, Scenario>> = {
  ...RECYCLE_1336_SCENARIOS,
  "decision-targets-own-field": {
    description: "#1309: pending choice of up to 2 units, all on your side of a battlefield.",
    config: spellsConfig("p1", FIELD_CHOICE_DEF.id),
    defs: FIELD_CHOICE_DEFS,
    viewer: "p1",
    intents: OWN_FIELD_INTENTS,
  },
  "decision-targets-opponent-field": {
    description:
      "#1309: pending choice of up to 2 units, all on the opponent's side of a battlefield.",
    config: spellsConfig("p1", FIELD_CHOICE_DEF.id),
    defs: FIELD_CHOICE_DEFS,
    viewer: "p1",
    intents: OPPONENT_FIELD_INTENTS,
  },
  "decision-targets-both-field": {
    description:
      "#1309: pending choice of up to 2 units, with targets on both sides of a battlefield.",
    config: spellsConfig("p1", FIELD_CHOICE_DEF.id),
    defs: FIELD_CHOICE_DEFS,
    viewer: "p1",
    intents: BOTH_FIELD_INTENTS,
  },
  "decision-targets-battlefield": {
    description: "#1309: pending choice of a battlefield (a target on the table with no side).",
    config: spellsConfig("p1", FIELD_BATTLEFIELD_DEF.id),
    defs: FIELD_BATTLEFIELD_DEFS,
    viewer: "p1",
    intents: [...KEEP_BOTH_AND_START, { type: "playCard", seat: "p1", cardId: "c73" }],
  },
  "base-gear-1337": {
    description:
      "#1337: p1's Base holds a selectable Equipment, a read-only Gear and an exhausted Equipment beside a unit.",
    config: BASE_GEAR_1337_CONFIG,
    defs: BASE_GEAR_1337_DEFS,
    viewer: "p1",
    intents: BASE_GEAR_1337_INTENTS,
  },
  "unit-gear-1342": {
    description:
      "#1342: Apprentice Smith holds six Equipment at the Base while Turn to Dust asks which Equipment to give [Temporary] to.",
    config: UNIT_GEAR_1342_CONFIG,
    defs: UNIT_GEAR_1342_DEFS,
    viewer: "p1",
    intents: UNIT_GEAR_1342_INTENTS,
  },
  "spell-on-chain": {
    description: "A spell awaits both players passing Priority.",
    config: duelConfig(SEED),
    defs: DECK_DEFS,
    viewer: "p1",
    intents: [
      ...KEEP_BOTH_AND_START,
      {
        type: "playCard",
        seat: "p1",
        cardId: "c73",
        payWith: [{ runeId: "c78", ability: "exhaust" }],
      },
    ],
  },
  "chain-stack": {
    description: "Three spells stacked on the chain, awaiting Priority passes.",
    config: CHAIN_STACK,
    defs: SCENIC_DEFS,
    viewer: "p1",
    intents: [
      ...KEEP_BOTH_AND_START,
      {
        type: "playCard",
        seat: "p1",
        cardId: "c73",
        payWith: [{ runeId: "c78", ability: "exhaust" }],
      },
      { type: "playCard", seat: "p1", cardId: "c72" },
      { type: "playCard", seat: "p1", cardId: "c80" },
    ],
  },
  showdown: {
    description: "A unit moves to a Battlefield and starts a Showdown.",
    config: duelConfig(SEED),
    defs: DECK_DEFS,
    viewer: "p1",
    intents: [
      ...KEEP_BOTH_AND_START,
      {
        type: "playCard",
        seat: "p1",
        cardId: "c70",
        location: { kind: "base", seat: "p1" },
        payWith: [
          { runeId: "c78", ability: "exhaust" },
          { runeId: "c79", ability: "exhaust" },
          // Sobra (a-unit-2 custa 2), mas os ids abaixo (c84, c28) dependem dela.
          { runeId: "c78", ability: "recycle" },
        ],
      },
      { type: "endTurn", seat: "p1" },
      { type: "endTurn", seat: "p2" },
      {
        type: "standardMove",
        seat: "p1",
        unitIds: ["c84"],
        destination: { kind: "battlefield", id: "c28" },
      },
    ],
  },
  "quick-draw": {
    description: "Play a Quick-Draw Equipment to boost your unit’s Might.",
    config: spellsConfig("p1", "quick-draw-gear"),
    defs: {
      ...DECK_DEFS,
      "quick-draw-gear": {
        ...DECK_DEFS["a-gear"]!,
        id: "quick-draw-gear",
        name: "Quick-Draw Gear",
        energyCost: 0,
        tags: ["Equipment"],
        keywords: [{ id: "quickDraw" }, { id: "equip", value: { energy: 2 } }],
        mightBonus: 2,
      },
    },
    viewer: "p1",
    intents: [
      ...KEEP_BOTH_AND_START,
      { type: "playCard", seat: "p1", cardId: "c70", location: BASE_P1, payWith: [...PAY_C78_C79] },
    ],
  },
  equipment: {
    description:
      "p1 has two ready units, Guardian Angel and Protector's Shield in hand, and ready Calm and Order runes (turn 5).",
    config: duelConfig(SEED),
    defs: EQUIPMENT_DEFS,
    viewer: "p1",
    intents: EQUIPMENT_INTENTS,
  },
  "azir-weaponmaster": {
    description:
      "p1's legend is Azir - Emperor of the Sands; Guardian Angel is in hand: play it, then Azir's Sand Soldier may take it with Weaponmaster (turn 5, #753).",
    config: duelConfig(SEED),
    defs: withTokenDefinitions({ ...EQUIPMENT_DEFS, "a-legend": AZIR_LEGEND_DEF }),
    viewer: "p1",
    // One Calm Power already in the pool: it pays Guardian Angel's Equip through Weaponmaster.
    intents: [
      ...EQUIPMENT_INTENTS,
      { type: "activateRune", seat: "p1", runeId: "c78", ability: "recycle" },
    ],
  },
  "azir-auto-768": {
    description:
      "The azir-weaponmaster board with Auto resolve on: Azir's ability passes by itself (#768).",
    config: duelConfig(SEED),
    defs: withTokenDefinitions({ ...EQUIPMENT_DEFS, "a-legend": AZIR_LEGEND_DEF }),
    viewer: "p1",
    intents: [
      ...EQUIPMENT_INTENTS,
      { type: "activateRune", seat: "p1", runeId: "c78", ability: "recycle" },
    ],
    autoResolveTriggers: true,
  },
  "two-units": {
    description: "p1 has two ready units in the Base and both battlefields are empty (turn 5).",
    config: duelConfig(SEED),
    defs: DECK_DEFS,
    viewer: "p1",
    intents: EQUIPMENT_INTENTS,
  },
  "occupied-battlefield": {
    description:
      "p2 holds a battlefield with two units; p1 has a ready unit and an exhausted one (turn 5).",
    config: duelConfig(SEED),
    defs: DECK_DEFS,
    viewer: "p1",
    intents: OPPONENT_HOLDS_A_BATTLEFIELD,
  },
  "assign-damage": {
    description: "p1 attacked p2's battlefield and assigns 2 damage between two units.",
    config: duelConfig(SEED),
    defs: DECK_DEFS,
    viewer: "p1",
    intents: ASSIGN_DAMAGE_INTENTS,
  },
  "assign-damage-crowd": {
    description: "p1 attacked p2's battlefield and assigns 2 damage among four enemy units (#683).",
    config: duelConfig(SEED),
    defs: CROWD_DEFS,
    viewer: "p1",
    intents: ASSIGN_DAMAGE_CROWD_INTENTS,
  },
  "replacement-enter-ready": {
    description: "A unit may enter the board ready.",
    config: duelConfig(SEED),
    viewer: "p1",
    defs: {
      ...DECK_DEFS,
      "a-unit-2": {
        ...DECK_DEFS["a-unit-2"]!,
        abilities: [
          {
            id: "enterReady",
            kind: "replacement",
            event: "enterBoard",
            filter: { self: true },
            mode: "as",
            may: true,
            replaceWith: [{ kind: "modifyEntry", exhausted: false }],
          },
        ],
      },
    },
    intents: KEEP_BOTH_AND_START,
  },
  "replacement-order": {
    description:
      "A unit has two entrance replacements, one ready and one exhausted: you order them.",
    config: duelConfig(SEED),
    viewer: "p1",
    defs: {
      ...DECK_DEFS,
      "a-unit-2": {
        ...DECK_DEFS["a-unit-2"]!,
        abilities: [
          {
            id: "enterReady",
            kind: "replacement",
            event: "enterBoard",
            filter: { self: true },
            mode: "as",
            replaceWith: [{ kind: "modifyEntry", exhausted: false }],
          },
          {
            id: "enterExhausted",
            kind: "replacement",
            event: "enterBoard",
            filter: { self: true },
            mode: "as",
            replaceWith: [{ kind: "modifyEntry", exhausted: true }],
          },
        ],
      },
    },
    intents: KEEP_BOTH_AND_START,
  },
  accelerate: {
    description: "Your Main Phase of turn 2: 3 Calm runes and a-unit-2 (cost 2) with [Accelerate].",
    config: ACCELERATE,
    viewer: "p2",
    defs: {
      ...DECK_DEFS,
      "a-unit-2": { ...DECK_DEFS["a-unit-2"]!, keywords: [{ id: "accelerate" }] },
    },
    intents: [...KEEP_BOTH_AND_START, { type: "endTurn", seat: "p1" }],
  },
  "decision-yes-no": decisionScenario(
    "p1's spell resolves and asks: you may draw 1 (yesNo).",
    "p1",
    "a-may-draw",
    P1_RESOLVES_C73,
  ),
  "decision-choose-mode": decisionScenario(
    "p1 plays a spell and chooses one of its two modes (chooseMode).",
    "p1",
    "a-choose-mode",
    [...KEEP_BOTH_AND_START, { type: "playCard", seat: "p1", cardId: "c73" }],
  ),
  "decision-choose-name": decisionScenario(
    "p1's spell resolves and asks to name a tag (chooseName).",
    "p1",
    "a-name-tag",
    P1_RESOLVES_C73,
  ),
  "repeat-modes": {
    description: "Choose a spell's mode, pay for Repeat, then choose its mode again.",
    config: spellsConfig("p1", "a-choose-mode"),
    defs: {
      ...DECK_DEFS,
      "a-choose-mode": {
        ...DECK_DEFS["a-choose-mode"]!,
        keywords: [{ id: "repeat", value: { energy: 1 } }],
      },
    },
    viewer: "p1",
    intents: [...KEEP_BOTH_AND_START, { type: "playCard", seat: "p1", cardId: "c73" }],
  },
  "decision-choose-number": decisionScenario(
    "p1's spell resolves: pay any amount of Energy, from 0 to 2 (chooseNumber).",
    "p1",
    "a-pay-any",
    P1_RESOLVES_C73,
  ),
  "decision-fallback": decisionScenario(
    "p1's spell resolves: discard 1 (chooseObjects, still without its own panel).",
    "p1",
    "a-discard",
    P1_RESOLVES_C73,
  ),
  "decision-opponent": decisionScenario(
    "p2's spell resolves and p2 decides whether to draw (yesNo) while p1 watches.",
    "p2",
    "b-may-draw",
    [
      ...KEEP_BOTH_AND_START,
      { type: "endTurn", seat: "p1" },
      { type: "playCard", seat: "p2", cardId: "c84" },
      { type: "passPriority", seat: "p2" },
      { type: "passPriority", seat: "p1" },
    ],
  ),
  "decision-choose-objects": {
    description:
      "p1 plays a spell that exhausts up to 2 units; four units are on the table (chooseObjects).",
    config: spellsConfig("p1", "a-exhaust-two"),
    defs: DECK_DEFS,
    viewer: "p1",
    intents: [...OPPONENT_HOLDS_A_BATTLEFIELD, { type: "playCard", seat: "p1", cardId: "c73" }],
  },
  "decision-distribute": {
    description:
      "p1's spell split 3 among 2 units resolves and asks how to divide the 3 (distribute).",
    config: spellsConfig("p1", "a-split-three"),
    defs: DECK_DEFS,
    viewer: "p1",
    intents: [
      ...OPPONENT_HOLDS_A_BATTLEFIELD,
      { type: "playCard", seat: "p1", cardId: "c73" },
      { type: "decide", seat: "p1", decisionId: "dc107", answer: ["c90", "c93"] },
      { type: "passPriority", seat: "p1" },
      { type: "passPriority", seat: "p2" },
    ],
  },
  "decision-choose-location": {
    description:
      "p1 plays a spell that moves a friendly unit and is asked where to move it (chooseLocation).",
    config: spellsConfig("p1", "a-move-friend"),
    defs: DECK_DEFS,
    viewer: "p1",
    intents: [...OPPONENT_HOLDS_A_BATTLEFIELD, { type: "playCard", seat: "p1", cardId: "c73" }],
  },
  "decision-top-or-bottom": {
    description: "p1 plays a gear whose trigger asks top or bottom of the Main Deck.",
    config: spellsConfig("p1", "a-top-or-bottom"),
    defs: SCENIC_DEFS,
    viewer: "p1",
    intents: [
      ...KEEP_BOTH_AND_START,
      { type: "playCard", seat: "p1", cardId: "c73", location: BASE_P1 },
      { type: "passPriority", seat: "p1" },
      { type: "passPriority", seat: "p2" },
    ],
  },
  "decision-choose-option": decisionScenario(
    "p1's spell resolves and chooses Cards or Runes (chooseOption).",
    "p1",
    "a-choose-option",
    P1_RESOLVES_C73,
    SCENIC_DEFS,
  ),
  "decision-look-top": decisionScenario(
    "p1's Stacked Deck resolves: look at the top 3 of the Main Deck and keep 1 (chooseObjects).",
    "p1",
    "a-look-top",
    P1_RESOLVES_C73,
    SCENIC_DEFS,
  ),
  "decision-choose-player": {
    description: "p1 plays a unit whose trigger asks to choose a player (choosePlayer).",
    config: spellsConfig("p1", "a-choose-player"),
    defs: SCENIC_DEFS,
    viewer: "p1",
    intents: [
      ...KEEP_BOTH_AND_START,
      { type: "playCard", seat: "p1", cardId: "c73", location: BASE_P1 },
      { type: "passPriority", seat: "p1" },
      { type: "passPriority", seat: "p2" },
    ],
  },
  "restricted-pool": {
    description: "p1 plays Lux - Crownguard, adding 2 Energy that can only pay for spells.",
    config: spellsConfig("p1", "a-restricted-energy"),
    defs: SCENIC_DEFS,
    viewer: "p1",
    intents: [
      ...KEEP_BOTH_AND_START,
      { type: "playCard", seat: "p1", cardId: "c73", location: BASE_P1 },
      { type: "passPriority", seat: "p1" },
      { type: "passPriority", seat: "p2" },
    ],
  },
  "decision-order-items": {
    description:
      "p1 has two units that trigger when a card is played; playing a third asks the order of the two triggers (orderItems).",
    config: {
      ...duelConfig(SEED),
      players: {
        p1: {
          ...DECK_A,
          mainDeck: DECK_A.mainDeck.map((id) =>
            id === "a-unit-2" ? "a-trigger-x" : id === "a-spell" ? "a-trigger-y" : id,
          ),
        },
        p2: DECK_B,
      },
    },
    defs: ORDER_ITEMS_DEFS,
    viewer: "p1",
    intents: [
      ...KEEP_BOTH_AND_START,
      { type: "playCard", seat: "p1", cardId: "c70", location: BASE_P1 },
      { type: "playCard", seat: "p1", cardId: "c73", location: BASE_P1 },
      { type: "passPriority", seat: "p1" },
      { type: "passPriority", seat: "p2" },
      { type: "playCard", seat: "p1", cardId: "c71", location: BASE_P1 },
    ],
  },
  opening: {
    description: "A fresh Duel: both players still have to mulligan.",
    config: duelConfig(SEED),
    defs: DECK_DEFS,
    viewer: "p1",
    intents: [],
  },
  "main-phase": {
    description: "Both players kept; p1 is in their Main Phase of turn 1.",
    config: duelConfig(SEED),
    defs: DECK_DEFS,
    viewer: "p1",
    intents: KEEP_BOTH_AND_START,
  },
  "opponent-turn": {
    description: "p1 ended turn 1 without playing; p2 is in their Main Phase of turn 2.",
    config: duelConfig(SEED),
    defs: DECK_DEFS,
    viewer: "p1",
    intents: [...KEEP_BOTH_AND_START, { type: "endTurn", seat: "p1" }],
  },
  "legion-discount": {
    description: "Play a card to unlock the Legion discount on Noxus Hopeful.",
    config: LEGION_DISCOUNT,
    defs: { ...DECK_DEFS, [NOXUS_HOPEFUL.id]: NOXUS_HOPEFUL },
    viewer: "p2",
    intents: [...KEEP_BOTH_AND_START, { type: "endTurn", seat: "p1" }],
  },
  "main-three-runes": {
    description: "Your Main Phase of turn 2: 3 ready runes, units costing 2 and 5 in hand.",
    config: MAIN_THREE_RUNES,
    defs: DECK_DEFS,
    viewer: "p2",
    intents: [...KEEP_BOTH_AND_START, { type: "endTurn", seat: "p1" }],
  },
  "main-two-domains": {
    description:
      "Your Main Phase of turn 2: 3 ready runes of 2 domains (Fury, Calm), units costing 2 and 5.",
    config: MAIN_TWO_DOMAINS,
    defs: DECK_DEFS,
    viewer: "p2",
    intents: [...KEEP_BOTH_AND_START, { type: "endTurn", seat: "p1" }],
  },
  "flow-from-trash": {
    description:
      "Your Main Phase of turn 2: a-flow (cost 2, Flow 1) was just played from your hand and is in your Trash, so it can be played again from there.",
    config: FLOW_FROM_TRASH,
    defs: { ...DECK_DEFS, [FLOW_SPELL.id]: FLOW_SPELL },
    viewer: "p2",
    intents: [
      ...KEEP_BOTH_AND_START,
      { type: "endTurn", seat: "p1" },
      {
        type: "playCard",
        seat: "p2",
        cardId: "c84",
        payWith: [
          { runeId: "c81", ability: "exhaust" },
          { runeId: "c82", ability: "exhaust" },
        ],
      },
      { type: "passPriority", seat: "p2" },
      { type: "passPriority", seat: "p1" },
    ],
  },
  incinerate: {
    description:
      "Annie × Garen starters (seed 31): p1's Main Phase of turn 5 with Incinerate in hand and a unit of each side at a battlefield.",
    config: INCINERATE,
    defs: INCINERATE_DEFS,
    viewer: "p1",
    intents: INCINERATE_INTENTS,
  },
  "disintegrate-friendlies": {
    description:
      "Turn 5: two friendly units moved to a battlefield and Disintegrate in hand, with no enemy unit on a battlefield (friendly-only targets, #735).",
    config: spellsConfig("p1", DISINTEGRATE_DEF.id),
    defs: DISINTEGRATE_DEFS,
    viewer: "p1",
    intents: DISINTEGRATE_FRIENDLIES_INTENTS,
  },
  "rocket-barrage-own-gear": {
    description:
      "Turn 5: p1 holds Rocket Barrage with only its own Recurve Bow as a legal target and no unit in a base (#741).",
    config: spellsConfig("p1", ROCKET_BARRAGE_DEF.id),
    defs: ROCKET_BARRAGE_DEFS,
    viewer: "p1",
    intents: ROCKET_BARRAGE_INTENTS,
  },
  "falling-star": {
    description:
      "Turn 5: p1 holds Falling Star and p2 has two units at a battlefield; both targets are chosen while playing the spell and the two Deals resolve in one chain item (355.6).",
    config: spellsConfig("p1", FALLING_STAR_DEF.id),
    defs: FALLING_STAR_DEFS,
    viewer: "p1",
    intents: OPPONENT_HOLDS_A_BATTLEFIELD,
  },
  "annie-ready-runes": {
    description:
      "Annie × Garen starters (seed 31): p1 ended turn 1 with 2 runes exhausted; Annie - Dark Child asks which to ready (chooseObjects, up to 2 runes on the table).",
    config: INCINERATE,
    defs: INCINERATE_DEFS,
    viewer: "p1",
    intents: INCINERATE_INTENTS.slice(0, 5),
  },
  "annie-ready-runes-late": {
    description:
      "Annie × Garen starters (seed 31), turn 5 (#640): p1 exhausts all 6 runes and ends the turn; Annie - Dark Child asks which to ready (up to 2 of 6 exhausted runes, overlapping on a narrow row).",
    config: INCINERATE,
    defs: INCINERATE_DEFS,
    viewer: "p1",
    intents: [
      ...INCINERATE_INTENTS,
      ...INCINERATE_RUNES.map((runeId) => ({
        type: "activateRune" as const,
        seat: "p1" as const,
        runeId,
        ability: "exhaust" as const,
      })),
      { type: "endTurn", seat: "p1" },
    ],
  },
  "base-crowd-755": {
    description:
      "Turn 5 (#755): p1's Base holds 14 objects (Gears, a Unit and Recruit tokens) and Ready Two asks which of 6 exhausted runes to ready (up to 2).",
    config: BASE_CROWD_CONFIG,
    defs: BASE_CROWD_DEFS,
    viewer: "p1",
    intents: [
      ...KEEP_BOTH_AND_START,
      {
        type: "playCard",
        seat: "p1",
        cardId: "c70",
        location: { kind: "base", seat: "p1" },
        payWith: [],
      },
      {
        type: "playCard",
        seat: "p1",
        cardId: "c72",
        location: { kind: "base", seat: "p1" },
        payWith: [],
      },
      { type: "playCard", seat: "p1", cardId: "c73", payWith: [] },
      { type: "passPriority", seat: "p1" },
      { type: "passPriority", seat: "p2" },
      { type: "playCard", seat: "p1", cardId: "c80", payWith: [] },
      { type: "passPriority", seat: "p1" },
      { type: "passPriority", seat: "p2" },
      { type: "endTurn", seat: "p1" },
      { type: "endTurn", seat: "p2" },
      { type: "playCard", seat: "p1", cardId: "c117", payWith: [] },
      { type: "passPriority", seat: "p1" },
      { type: "passPriority", seat: "p2" },
      { type: "endTurn", seat: "p1" },
      { type: "endTurn", seat: "p2" },
      { type: "playCard", seat: "p1", cardId: "c135", payWith: [] },
      { type: "passPriority", seat: "p1" },
      { type: "passPriority", seat: "p2" },
      { type: "activateRune", seat: "p1", runeId: "c78", ability: "exhaust" },
      { type: "activateRune", seat: "p1", runeId: "c79", ability: "exhaust" },
      { type: "activateRune", seat: "p1", runeId: "c115", ability: "exhaust" },
      { type: "activateRune", seat: "p1", runeId: "c116", ability: "exhaust" },
      { type: "activateRune", seat: "p1", runeId: "c133", ability: "exhaust" },
      { type: "activateRune", seat: "p1", runeId: "c134", ability: "exhaust" },
      { type: "playCard", seat: "p1", cardId: "c71", payWith: [] },
    ],
  },
  "base-fan-1244": {
    description:
      "Turn 1 (#1244): p1's Base holds 3 cards, 1 ready Traveling Merchant followed by 2 exhausted units.",
    config: BASE_FAN_CONFIG,
    defs: BASE_FAN_DEFS,
    viewer: "p1",
    intents: [
      ...KEEP_BOTH_AND_START,
      { type: "playCard", seat: "p1", cardId: "c56", location: BASE_P1, payWith: [] },
      { type: "playCard", seat: "p1", cardId: "c57", location: BASE_P1, payWith: [] },
      { type: "playCard", seat: "p1", cardId: "c66", location: BASE_P1, payWith: [] },
    ],
  },
  "base-fan-1244-middle": {
    description:
      "Turn 1 (#1244): p1's Base holds 3 cards, the ready Traveling Merchant between two exhausted units.",
    config: BASE_FAN_CONFIG,
    defs: BASE_FAN_DEFS,
    viewer: "p1",
    intents: [
      ...KEEP_BOTH_AND_START,
      { type: "playCard", seat: "p1", cardId: "c57", location: BASE_P1, payWith: [] },
      { type: "playCard", seat: "p1", cardId: "c56", location: BASE_P1, payWith: [] },
      { type: "playCard", seat: "p1", cardId: "c66", location: BASE_P1, payWith: [] },
    ],
  },
  "base-fan-1244-last": {
    description:
      "Turn 1 (#1244): p1's Base holds 3 cards, two exhausted units followed by the ready Traveling Merchant.",
    config: BASE_FAN_CONFIG,
    defs: BASE_FAN_DEFS,
    viewer: "p1",
    intents: [
      ...KEEP_BOTH_AND_START,
      { type: "playCard", seat: "p1", cardId: "c57", location: BASE_P1, payWith: [] },
      { type: "playCard", seat: "p1", cardId: "c66", location: BASE_P1, payWith: [] },
      { type: "playCard", seat: "p1", cardId: "c56", location: BASE_P1, payWith: [] },
    ],
  },
  "crowded-field-1078": {
    description:
      "Turn 11 (#1078): p1 controls a crowded Bandle Scouts' Academy (Recruit x4, other units, a Facedown) and holds a [Hidden] Sneaky Deckhand to play there.",
    config: CROWDED_FIELD_CONFIG,
    defs: CROWDED_FIELD_DEFS,
    viewer: "p1",
    intents: CROWDED_FIELD_INTENTS,
  },
  "base-units-761": {
    description:
      "Turn 15 (#761): p1's Base holds 8 different units, 2 Hand Hammers, a Battle Pennant and a Sand Soldier, all ready to move.",
    config: BASE_UNITS_CONFIG,
    defs: BASE_UNITS_DEFS,
    viewer: "p1",
    intents: [
      ...KEEP_BOTH_AND_START,
      {
        type: "playCard",
        seat: "p1",
        cardId: "c62",
        location: { kind: "base", seat: "p1" },
        payWith: [],
      },
      {
        type: "playCard",
        seat: "p1",
        cardId: "c63",
        location: { kind: "base", seat: "p1" },
        payWith: [],
      },
      {
        type: "playCard",
        seat: "p1",
        cardId: "c64",
        location: { kind: "base", seat: "p1" },
        payWith: [],
      },
      {
        type: "playCard",
        seat: "p1",
        cardId: "c65",
        location: { kind: "base", seat: "p1" },
        payWith: [],
      },
      {
        type: "playCard",
        seat: "p1",
        cardId: "c72",
        location: { kind: "base", seat: "p1" },
        payWith: [],
      },
      { type: "endTurn", seat: "p1" },
      { type: "endTurn", seat: "p2" },
      {
        type: "playCard",
        seat: "p1",
        cardId: "c94",
        location: { kind: "base", seat: "p1" },
        payWith: [],
      },
      { type: "endTurn", seat: "p1" },
      { type: "endTurn", seat: "p2" },
      {
        type: "playCard",
        seat: "p1",
        cardId: "c103",
        location: { kind: "base", seat: "p1" },
        payWith: [],
      },
      { type: "endTurn", seat: "p1" },
      { type: "endTurn", seat: "p2" },
      {
        type: "playCard",
        seat: "p1",
        cardId: "c112",
        location: { kind: "base", seat: "p1" },
        payWith: [],
      },
      { type: "endTurn", seat: "p1" },
      { type: "endTurn", seat: "p2" },
      {
        type: "playCard",
        seat: "p1",
        cardId: "c121",
        location: { kind: "base", seat: "p1" },
        payWith: [],
      },
      { type: "endTurn", seat: "p1" },
      { type: "endTurn", seat: "p2" },
      {
        type: "playCard",
        seat: "p1",
        cardId: "c130",
        location: { kind: "base", seat: "p1" },
        payWith: [],
      },
      { type: "endTurn", seat: "p1" },
      { type: "endTurn", seat: "p2" },
      {
        type: "playCard",
        seat: "p1",
        cardId: "c136",
        location: { kind: "base", seat: "p1" },
        payWith: [],
      },
      { type: "endTurn", seat: "p1" },
      { type: "endTurn", seat: "p2" },
      { type: "playCard", seat: "p1", cardId: "c141", payWith: [] },
      { type: "passPriority", seat: "p1" },
      { type: "passPriority", seat: "p2" },
    ],
  },
  "screenshot-combat": {
    description:
      "Real card art for visual review: p1 attacked and assigns combat damage between two units.",
    config: duelConfig(SEED),
    defs: SCENIC_DEFS,
    viewer: "p1",
    intents: ASSIGN_DAMAGE_INTENTS,
  },
  "screenshot-decision": decisionScenario(
    "Real card art for visual review: p1's spell asks an optional draw (yesNo).",
    "p1",
    "a-may-draw",
    P1_RESOLVES_C73,
    SCENIC_DEFS,
  ),
  "champion-ready": {
    description: "Your Main Phase of turn 2: 3 ready Mind runes pay for your Chosen Champion.",
    config: CHAMPION_READY,
    defs: DECK_DEFS,
    viewer: "p2",
    intents: [...KEEP_BOTH_AND_START, { type: "endTurn", seat: "p1" }],
  },
  "main-button-full-1295": {
    description:
      "#1295: a spell on the Chain with ten units per side (five on each battlefield) and eleven cards in hand.",
    config: duelConfig(SEED),
    defs: MAIN_BUTTON_FULL_DEFS,
    viewer: "p1",
    intents: [],
    baselineState: MAIN_BUTTON_FULL.state,
  },
  "large-hand": {
    description:
      "Turn 13: p1 has 11 cards in hand (large fan without scrolling, §5) and nothing on the board.",
    config: duelConfig(SEED),
    defs: SCENIC_DEFS,
    viewer: "p1",
    intents: [
      ...KEEP_BOTH_AND_START,
      ...Array.from({ length: 12 }, (_, index) => ({
        type: "endTurn" as const,
        seat: index % 2 === 0 ? ("p1" as const) : ("p2" as const),
      })),
    ],
  },
  "hidden-card": {
    description:
      "Turn 3: you control a battlefield and hold a [Hidden] unit (a-unit-2); hide it there, then play it on a later turn.",
    config: duelConfig(SEED),
    defs: {
      ...DECK_DEFS,
      "a-unit-2": { ...DECK_DEFS["a-unit-2"]!, keywords: [{ id: "hidden" }] },
    },
    viewer: "p1",
    intents: [
      ...KEEP_BOTH_AND_START,
      { type: "playCard", seat: "p1", cardId: "c70", location: BASE_P1, payWith: [...PAY_C78_C79] },
      { type: "endTurn", seat: "p1" },
      { type: "endTurn", seat: "p2" },
      {
        type: "standardMove",
        seat: "p1",
        unitIds: ["c83"],
        destination: { kind: "battlefield", id: "c5" },
      },
      { type: "passFocus", seat: "p1" },
      { type: "passFocus", seat: "p2" },
    ],
  },
  "trigger-order-742": {
    description:
      'Turn 5 (#742): Scorchclaw (Hunt 2) holds Amateur Recital; both trigger on the hold, so p1 orders them (each item says what it does) and then answers the Recital\'s "you may".',
    config: duelConfig(SEED),
    defs: {
      ...DECK_DEFS,
      "a-unit-2": realCard("Scorchclaw", "a-unit-2", { energyCost: 2, powerCost: [] }),
      "b-bf-3": { ...toCardDefinition(findCatalogCard("Amateur Recital")!), id: "b-bf-3" },
    },
    viewer: "p1",
    intents: [
      ...HOLD_BATTLEFIELD_T3,
      // The conquer gave Hunt's XP on the Chain; resolve it before the turn can end.
      { type: "passPriority", seat: "p1" },
      { type: "passPriority", seat: "p2" },
      { type: "endTurn", seat: "p1" },
      { type: "endTurn", seat: "p2" },
    ],
  },
  "trigger-order-748": {
    description:
      "Turn 5 (#748): Scorchclaw (Hunt 2) holds Demacian Standard, which prints two triggered lines; the order prompt shows only its hold line.",
    config: duelConfig(SEED),
    defs: {
      ...DECK_DEFS,
      "a-unit-2": realCard("Scorchclaw", "a-unit-2", { energyCost: 2, powerCost: [] }),
      "b-bf-3": {
        ...toCardDefinition(findCatalogCard("Demacian Standard")!),
        id: "b-bf-3",
        type: "battlefield",
      },
    },
    viewer: "p1",
    intents: [
      ...HOLD_BATTLEFIELD_T3,
      // The conquer gave Hunt's XP on the Chain; resolve it before the turn can end.
      { type: "passPriority", seat: "p1" },
      { type: "passPriority", seat: "p2" },
      { type: "endTurn", seat: "p1" },
      { type: "endTurn", seat: "p2" },
    ],
  },
  "two-trigger-lines-748": {
    description:
      'Turn 5 (#748): Blast Cone prints two triggered lines; its optional play trigger names only the line that triggered ("move an enemy unit").',
    config: spellsConfig("p1", "a-spell"),
    defs: {
      ...DECK_DEFS,
      "a-spell": realCard("Blast Cone", "a-spell", {
        type: "unit",
        might: 2,
        energyCost: 0,
        powerCost: [],
      }),
    },
    viewer: "p1",
    intents: [
      ...OPPONENT_HOLDS_A_BATTLEFIELD,
      { type: "playCard", seat: "p1", cardId: "c73", location: BASE_P1, payWith: [] },
      { type: "decide", seat: "p1", decisionId: "dc112", answer: ["c90"] },
      { type: "decide", seat: "p1", decisionId: "dc113", answer: "base" },
      { type: "passPriority", seat: "p1" },
      { type: "passPriority", seat: "p2" },
    ],
  },
  "abandoned-hall": {
    description:
      "Turn 3: you hold Abandoned Hall with one unit there and play a spell; the Hall asks whether to give that unit +1 Might (#616).",
    config: duelConfig(SEED),
    defs: {
      ...DECK_DEFS,
      "b-bf-3": { ...toCardDefinition(findCatalogCard("Abandoned Hall")!), id: "b-bf-3" },
    },
    viewer: "p1",
    intents: [
      ...KEEP_BOTH_AND_START,
      { type: "playCard", seat: "p1", cardId: "c70", location: BASE_P1, payWith: [...PAY_C78_C79] },
      { type: "endTurn", seat: "p1" },
      { type: "endTurn", seat: "p2" },
      {
        type: "standardMove",
        seat: "p1",
        unitIds: ["c83"],
        destination: { kind: "battlefield", id: "c5" },
      },
      { type: "passFocus", seat: "p1" },
      { type: "passFocus", seat: "p2" },
      { type: "playCard", seat: "p1", cardId: "c73", payWith: [...PAY_C78_C79] },
      // 420.4.a: the spell resolves first; the Hall trigger goes on the chain after it.
      { type: "passPriority", seat: "p1" },
      { type: "passPriority", seat: "p2" },
    ],
  },
  "tideturner-gust": {
    description:
      "Turn 3 (#629): Tideturner and a friendly Might-2 unit holding a battlefield; the opponent has Gust. Play Tideturner, pick the unit, and let them answer with Gust.",
    config: duelConfig(SEED),
    defs: {
      ...DECK_DEFS,
      "a-spell": realCard("Tideturner", "a-spell"),
      "b-reaction": realCard("Gust", "b-reaction"),
    },
    viewer: "p1",
    intents: HOLD_BATTLEFIELD_T3,
  },
  "hidden-astral-heron": {
    description:
      "Turn 5 (#629): Astral Heron holds a battlefield and a Hidden Block sits in its Facedown Zone (hidden turn 3); the opponent has a unit and Star-Crossed. Play Block from the Facedown Zone and let them bounce the Heron in response.",
    config: duelConfig(SEED),
    defs: {
      ...DECK_DEFS,
      // The Heron costs 2 here so it is already on the board by turn 3.
      "a-unit-2": realCard("Astral Heron", "a-unit-2", { energyCost: 2, powerCost: [] }),
      "a-spell": realCard("Block", "a-spell"),
      // No Chaos rune in the fixture decks: Star-Crossed's [Chaos] is waived.
      "b-reaction": realCard("Star-Crossed", "b-reaction", { powerCost: [] }),
    },
    viewer: "p1",
    intents: [
      ...HOLD_BATTLEFIELD_T3,
      {
        type: "hide",
        seat: "p1",
        cardId: "c73",
        battlefieldId: "c5",
        payWith: [{ runeId: "c88", ability: "recycle" }],
      },
      { type: "endTurn", seat: "p1" },
      {
        type: "playCard",
        seat: "p2",
        cardId: "c75",
        location: BASE_P2,
        payWith: [{ runeId: "c84", ability: "exhaust" }],
      },
      { type: "endTurn", seat: "p2" },
    ],
  },
  "hall-discipline-defy": {
    description:
      "Turn 3 (#629, 420.4.a): you hold Abandoned Hall with a unit there and play Discipline; the opponent passes (they could Defy it before it resolves), and once it resolves the Hall asks its optional prompt.",
    config: P2_CALM_RUNES,
    defs: {
      ...DECK_DEFS,
      "b-bf-3": realCard("Abandoned Hall", "b-bf-3"),
      "a-reaction": realCard("Discipline", "a-reaction"),
      "b-reaction": realCard("Defy", "b-reaction"),
    },
    viewer: "p1",
    intents: [
      ...HOLD_BATTLEFIELD_T3,
      { type: "playCard", seat: "p1", cardId: "c72", payWith: [...PAY_C78_C79] },
      // 420.4.a: Discipline resolves first; only then does the Hall trigger ask.
      { type: "passPriority", seat: "p1" },
      { type: "passPriority", seat: "p2" },
    ],
  },
  "discipline-response": {
    description:
      "Turn 3 (#629, #992): you played Discipline; before it resolves (420.4.a) it is on the Chain and the opponent holds Priority with Defy legal.",
    config: P2_CALM_RUNES,
    defs: {
      ...DECK_DEFS,
      "b-bf-3": realCard("Abandoned Hall", "b-bf-3"),
      "a-reaction": realCard("Discipline", "a-reaction"),
      "b-reaction": realCard("Defy", "b-reaction"),
    },
    viewer: "p1",
    intents: [
      ...HOLD_BATTLEFIELD_T3,
      { type: "playCard", seat: "p1", cardId: "c72", payWith: [...PAY_C78_C79] },
      { type: "passPriority", seat: "p1" },
    ],
  },
  "guardian-angel": {
    description:
      "Combat at Navori Fighting Pit: p1's unit is equipped with Guardian Angel; assign lethal damage to see Guardian Angel die instead and the unit recalled exhausted (#632).",
    config: duelConfig(SEED),
    defs: EQUIPMENT_DEFS,
    viewer: "p1",
    intents: GUARDIAN_ANGEL_INTENTS,
  },
  "gear-combat": {
    description:
      "Combat at Navori Fighting Pit: p1 attacked with a unit equipped with Long Sword and holds Focus (#618).",
    config: spellsConfig("p1", LONG_SWORD.id),
    defs: { ...SCENIC_DEFS, [LONG_SWORD.id]: LONG_SWORD },
    viewer: "p1",
    intents: GEAR_COMBAT_INTENTS,
  },
  "diana-legend": {
    description:
      "Turn 3: p1's Legend is Diana - Scorn of the Moon and p1's unit just moved to an empty battlefield, so a Showdown is open with p1 holding Focus; activate the Legend for 1 Energy that only pays during the Showdown.",
    config: DIANA_LEGEND_CONFIG,
    defs: { ...DECK_DEFS, [DIANA_LEGEND.id]: DIANA_LEGEND },
    viewer: "p1",
    intents: [
      ...KEEP_BOTH_AND_START,
      { type: "playCard", seat: "p1", cardId: "c70", location: BASE_P1, payWith: [...PAY_C78_C79] },
      { type: "endTurn", seat: "p1" },
      { type: "endTurn", seat: "p2" },
      {
        type: "standardMove",
        seat: "p1",
        unitIds: ["c83"],
        destination: { kind: "battlefield", id: "c5" },
      },
    ],
  },
  "akali-empower": {
    description:
      "Turn 5, p1's Main Phase: Akali - Rogue Assassin is p1's Legend and Akali - Deadly Weapon is on p1's Base, so both can pay their Empower.",
    config: AKALI_EMPOWER,
    defs: { ...DECK_DEFS, [AKALI_LEGEND.id]: AKALI_LEGEND, [AKALI_UNIT.id]: AKALI_UNIT },
    viewer: "p1",
    intents: [
      ...KEEP_BOTH_AND_START,
      { type: "endTurn", seat: "p1" },
      { type: "endTurn", seat: "p2" },
      {
        type: "playCard",
        seat: "p1",
        cardId: "c90",
        location: BASE_P1,
        payWith: [
          { runeId: "c98", ability: "exhaust" },
          { runeId: "c99", ability: "exhaust" },
          { runeId: "c105", ability: "exhaust" },
        ],
      },
      { type: "endTurn", seat: "p1" },
      { type: "endTurn", seat: "p2" },
    ],
  },
  "irelia-discount": {
    description:
      "Your Main Phase of turn 2: Irelia - Graceful is on your Base and a 2-Energy spell that chooses a unit is in hand.",
    config: IRELIA_DISCOUNT,
    defs: { ...DECK_DEFS, [IRELIA_SCENARIO.id]: IRELIA_SCENARIO, [IRELIA_BOLT.id]: IRELIA_BOLT },
    viewer: "p2",
    intents: [
      ...KEEP_BOTH_AND_START,
      { type: "endTurn", seat: "p1" },
      {
        type: "playCard",
        seat: "p2",
        cardId: "c94",
        location: { kind: "base", seat: "p2" },
      },
    ],
  },
};

export function isScenarioId(value: unknown): value is ScenarioId {
  return typeof value === "string" && (SCENARIO_IDS as readonly string[]).includes(value);
}

export function createScenarioController(id: ScenarioId): MatchController {
  const { config, defs, viewer, intents, autoResolveTriggers, baselineState } = SCENARIOS[id];
  return createMatchController({
    config,
    defs,
    viewer,
    initialIntents: baselineState === undefined ? intents : undefined,
    ...(baselineState === undefined ? {} : { baselineState }),
    ...(autoResolveTriggers ? { autoResolveTriggers } : {}),
  });
}
