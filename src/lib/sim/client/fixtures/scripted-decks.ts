/**
 * Synthetic decks with fake card scripts (draw, buff, trigger, activated) for
 * the smoke test of `legalIntents` (#71). They are `DECK_A` and `DECK_B` with
 * some cards swapped for scripted ones of the same cost, so the F1 decks and
 * the hashes pinned on them stay as they are.
 */

import type { CardDefinition, CardDefinitionMap, GameConfigInput } from "@/lib/sim/engine";
import { DECK_A, DECK_B, DECK_DEFS } from "./decks";

const draw1 = { kind: "draw", amount: 1 } as const;

function scripted(
  id: string,
  type: CardDefinition["type"],
  domain: "fury" | "mind",
  energyCost: number,
  extra: Partial<CardDefinition>,
): CardDefinition {
  return { id, name: id, type, domains: [domain], energyCost, powerCost: [], tags: [], ...extra };
}

/** One scripted card per mechanic, for each deck (`s-a-…` for Fury, `s-b-…` for Mind). */
function scriptedCards(prefix: "a" | "b", domain: "fury" | "mind"): CardDefinition[] {
  return [
    // "Draw 1."
    scripted(`s-${prefix}-draw-spell`, "spell", domain, 1, { effect: draw1 }),
    // "When you play me, draw 1."
    scripted(`s-${prefix}-trigger-unit`, "unit", domain, 2, {
      might: 2,
      abilities: [
        {
          id: "onPlay",
          kind: "triggered",
          trigger: { event: "cardPlayed", filter: { self: true } },
          effect: draw1,
        },
      ],
    }),
    // "When you play me, buff me."
    scripted(`s-${prefix}-buff-unit`, "unit", domain, 1, {
      might: 1,
      abilities: [
        {
          id: "onPlay",
          kind: "triggered",
          trigger: { event: "cardPlayed", filter: { self: true } },
          effect: { kind: "buff", target: "self" },
        },
      ],
    }),
    // "[1], [E]: Draw 1."
    scripted(`s-${prefix}-draw-gear`, "gear", domain, 0, {
      abilities: [
        {
          id: "draw",
          kind: "activated",
          cost: { energy: 1, exhaustSelf: true },
          effect: draw1,
        },
      ],
    }),
  ];
}

export const SCRIPTED_DEFS: CardDefinitionMap = {
  ...DECK_DEFS,
  ...Object.fromEntries(
    [...scriptedCards("a", "fury"), ...scriptedCards("b", "mind")].map((def) => [def.id, def]),
  ),
};

/** `deck` with the filler cards swapped for the scripted ones (same size). */
function scriptedDeck<D extends { mainDeck: string[] }>(deck: D, prefix: "a" | "b"): D {
  const swaps: Record<string, string> = {
    [`${prefix}-unit-1`]: `s-${prefix}-buff-unit`,
    [`${prefix}-spell`]: `s-${prefix}-draw-spell`,
    [`${prefix}-gear`]: `s-${prefix}-draw-gear`,
    [`${prefix}-unit-3`]: `s-${prefix}-trigger-unit`,
  };
  return { ...deck, mainDeck: deck.mainDeck.map((id) => swaps[id] ?? id) };
}

/** A Duel config whose decks hold the scripted cards: A for p1, B for p2. */
export function scriptedDuelConfig(seed: number): GameConfigInput {
  return {
    seed,
    mode: "duel",
    players: { p1: scriptedDeck(DECK_A, "a"), p2: scriptedDeck(DECK_B, "b") },
  };
}
