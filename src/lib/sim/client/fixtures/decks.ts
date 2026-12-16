/**
 * Two minimal synthetic decks for scenario and smoke tests: units, gear and
 * spells with no text, of several costs and domains, plus the legend,
 * champion, runes and battlefields a Duel config needs.
 */

import type { CardDefinition, CardDefinitionMap, Domain, GameConfigInput } from "@/lib/sim/engine";
import { BASIC_RUNE_ABILITIES } from "@/lib/sim/scripts/cards";

function card(
  id: string,
  type: CardDefinition["type"],
  domains: readonly Domain[],
  energyCost = 0,
  powerCost: readonly Domain[] = [],
  extra: Partial<CardDefinition> = {},
): CardDefinition {
  return { id, name: id, type, domains, energyCost, powerCost, tags: [], ...extra };
}

/** A Basic Rune: its script's two Add abilities (164.2). */
const rune = (id: string, domain: Domain) =>
  card(id, "rune", [domain], 0, [], { abilities: BASIC_RUNE_ABILITIES });

/** A 0-cost spell whose effect asks a decision when it resolves (or, for modes, when played). */
const decisionSpell = (
  id: string,
  domain: Domain,
  effect: CardDefinition["effect"],
  extra: Partial<CardDefinition> = {},
) => card(id, "spell", [domain], 0, [], { effect, ...extra });

const DRAW_1 = { kind: "draw", amount: 1 } as const;

const unit = (
  id: string,
  domain: Domain,
  energy: number,
  power: Domain[],
  might: number,
  extra: Partial<CardDefinition> = {},
) => card(id, "unit", [domain], energy, power, { might, ...extra });

/** Every definition the two decks use. */
export const DECK_DEFS: CardDefinitionMap = Object.fromEntries(
  [
    // Deck A: Fury / Calm.
    card("a-legend", "legend", ["fury", "calm"]),
    unit("a-champion", "fury", 3, ["fury"], 4),
    unit("a-unit-1", "fury", 1, [], 1),
    unit("a-unit-2", "calm", 2, [], 2),
    unit("a-unit-3", "fury", 2, ["fury"], 3),
    unit("a-unit-5", "calm", 4, ["calm"], 5),
    card("a-gear", "gear", ["calm"], 1),
    card("a-spell", "spell", ["fury"], 1),
    card("a-reaction", "spell", ["calm"], 0, [], { timing: "reaction" }),
    card("a-action", "spell", ["fury"], 1, [], { timing: "action" }),
    unit("a-unit-6", "calm", 5, ["calm", "calm"], 6),
    rune("a-rune-fury", "fury"),
    rune("a-rune-calm", "calm"),
    card("a-bf-1", "battlefield", []),
    card("a-bf-2", "battlefield", []),
    card("a-bf-3", "battlefield", []),
    // Deck B: Mind / Body.
    card("b-legend", "legend", ["mind", "body"]),
    unit("b-champion", "mind", 2, ["mind"], 3),
    unit("b-unit-1", "body", 1, [], 2),
    unit("b-unit-3", "mind", 3, [], 3),
    unit("b-unit-4", "body", 3, ["body"], 4),
    card("b-gear", "gear", ["body"], 2),
    card("b-spell", "spell", ["mind"], 2, ["mind"]),
    card("b-action", "spell", ["body"], 1, [], { timing: "action" }),
    card("b-reaction", "spell", ["mind"], 1, [], { timing: "reaction" }),
    unit("b-unit-2", "mind", 2, [], 1),
    unit("b-unit-5", "body", 4, ["body"], 5),
    rune("b-rune-mind", "mind"),
    // Decision scenarios (#118): spells that ask yesNo, chooseMode, chooseNumber and
    // chooseObjects. Only the decks of those scenarios hold them.
    decisionSpell("a-may-draw", "fury", { kind: "may", step: DRAW_1 }),
    decisionSpell("a-choose-mode", "fury", {
      kind: "chooseMode",
      count: 1,
      modes: [DRAW_1, { kind: "draw", amount: 2 }],
    }),
    decisionSpell("a-pay-any", "fury", {
      kind: "payToDo",
      cost: { payAny: { of: "energy", bind: "paid" } },
      step: { kind: "draw", amount: { bound: "paid" } },
    }),
    decisionSpell("a-discard", "fury", { kind: "discard", amount: 1 }),
    decisionSpell("b-may-draw", "mind", { kind: "may", step: DRAW_1 }),
    // #119: decisions that point at things on the table.
    decisionSpell("a-exhaust-two", "fury", {
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, count: { upTo: 2 }, bind: "t" },
        { kind: "exhaust", target: { bound: "t" } },
      ],
    }),
    decisionSpell("a-split-three", "fury", {
      kind: "sequence",
      steps: [{ kind: "split", filter: { type: "unit" }, total: 3, upTo: 2, bind: "t" }],
    }),
    decisionSpell("a-move-friend", "fury", {
      kind: "move",
      units: { type: "unit", controller: "friendly" },
      to: "chosen",
    }),
    // #474: look at the top 3 of the Main Deck and keep 1 (the top sheet).
    decisionSpell(
      "a-look-top",
      "fury",
      {
        kind: "sequence",
        steps: [
          { kind: "look", amount: 3, bind: "looked" },
          {
            kind: "chooseFromLooked",
            from: { bound: "looked" },
            count: { exact: 1 },
            bind: "chosen",
          },
          { kind: "moveLooked", target: { bound: "chosen" }, to: "hand" },
          { kind: "recycle", target: { bound: "looked" } },
        ],
      },
      { name: "Stacked Deck" },
    ),
    decisionSpell("a-name-tag", "fury", {
      kind: "chooseName",
      among: "tag",
      bind: "tag",
    }),
    // #464: decisions that get their own panel (top/bottom, option, player).
    // The real printed names give the scenarios catalogue art and rules text.
    decisionSpell(
      "a-choose-option",
      "calm",
      {
        kind: "chooseOption",
        options: ["Cards", "Runes"],
        bind: "pick",
      },
      { name: "Party Favors" },
    ),
    unit("a-choose-player", "chaos", 0, [], 2, {
      name: "Bewitching Spirit",
      abilities: [
        {
          id: "choosePlayer",
          kind: "triggered",
          trigger: { event: "cardPlayed", filter: { self: true } },
          effect: { kind: "choosePlayer", among: "any", bind: "who" },
        },
      ],
    }),
    card("a-top-or-bottom", "gear", ["order"], 0, [], {
      name: "Altar of Memories",
      abilities: [
        {
          id: "topOrBottom",
          kind: "triggered",
          trigger: { event: "cardPlayed", filter: { self: true } },
          effect: { kind: "putOnDeck", target: "self", position: "chosen" },
        },
      ],
    }),
    unit("a-restricted-energy", "order", 0, [], 3, {
      name: "Lux - Crownguard",
      abilities: [
        {
          id: "addEnergyForSpells",
          kind: "triggered",
          trigger: { event: "cardPlayed", filter: { self: true } },
          effect: { kind: "add", energy: 2, spendOnly: "spells" },
        },
      ],
    }),
    rune("b-rune-body", "body"),
    card("b-bf-1", "battlefield", []),
    card("b-bf-2", "battlefield", []),
    card("b-bf-3", "battlefield", []),
  ].map((def) => [def.id, def]),
);

/** Triggered abilities are only needed in the orderItems scenario. */
export const ORDER_ITEMS_DEFS: CardDefinitionMap = {
  ...DECK_DEFS,
  ...Object.fromEntries(
    [
      // Two units that trigger on the same play: their triggers must be put in order.
      card("a-trigger-x", "unit", ["fury"], 0, [], {
        might: 1,
        abilities: [
          {
            id: "x",
            kind: "triggered",
            trigger: { event: "cardPlayed" },
            effect: DRAW_1,
          },
        ],
      }),
      card("a-trigger-y", "unit", ["fury"], 0, [], {
        might: 1,
        abilities: [
          {
            id: "y",
            kind: "triggered",
            trigger: { event: "cardPlayed" },
            effect: DRAW_1,
          },
        ],
      }),
    ].map((def) => [def.id, def]),
  ),
};

const twice = (ids: string[]) => [...ids, ...ids];

export const DECK_A = {
  legend: "a-legend",
  champion: "a-champion",
  mainDeck: twice([
    "a-unit-1",
    "a-unit-1",
    "a-unit-2",
    "a-unit-2",
    "a-unit-3",
    "a-unit-5",
    "a-gear",
    "a-spell",
    "a-spell",
    "a-reaction",
  ]),
  runeDeck: [...Array<string>(6).fill("a-rune-fury"), ...Array<string>(6).fill("a-rune-calm")],
  battlefields: ["a-bf-1", "a-bf-2", "a-bf-3"],
};

export const DECK_B = {
  legend: "b-legend",
  champion: "b-champion",
  mainDeck: twice([
    "b-unit-1",
    "b-unit-1",
    "b-unit-3",
    "b-unit-3",
    "b-unit-4",
    "b-gear",
    "b-spell",
    "b-action",
    "b-reaction",
    "b-reaction",
  ]),
  runeDeck: [...Array<string>(6).fill("b-rune-mind"), ...Array<string>(6).fill("b-rune-body")],
  battlefields: ["b-bf-1", "b-bf-2", "b-bf-3"],
};

/** `deck` with every spell swapped for `spell` (same size, so the other card ids stay put). */
export function withSpells<D extends { mainDeck: string[] }>(deck: D, spell: string): D {
  const spells = new Set([
    "a-spell",
    "a-reaction",
    "a-action",
    "b-spell",
    "b-reaction",
    "b-action",
  ]);
  return { ...deck, mainDeck: deck.mainDeck.map((id) => (spells.has(id) ? spell : id)) };
}

/** A Duel config with deck A for p1 and deck B for p2. */
export function duelConfig(seed: number): GameConfigInput {
  return { seed, mode: "duel", players: { p1: DECK_A, p2: DECK_B } };
}

/**
 * The Phase 2 decks (smoke test until victory): decks A and B plus units of
 * Might 1 to 6 and more `action` / `reaction` spells, all without text.
 */
export const DECK_A_F2 = {
  ...DECK_A,
  mainDeck: [...DECK_A.mainDeck, "a-unit-6", "a-unit-3", "a-action", "a-action", "a-reaction"],
};

export const DECK_B_F2 = {
  ...DECK_B,
  mainDeck: [...DECK_B.mainDeck, "b-unit-2", "b-unit-5", "b-unit-4", "b-action", "b-reaction"],
};

/** A Duel config with the Phase 2 decks: A for p1, B for p2. */
export function duelConfigF2(seed: number): GameConfigInput {
  return { seed, mode: "duel", players: { p1: DECK_A_F2, p2: DECK_B_F2 } };
}
