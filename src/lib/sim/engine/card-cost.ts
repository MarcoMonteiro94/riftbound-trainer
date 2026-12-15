/**
 * 206: the printed cost of a card (Energy and Power), before any cost
 * modifier. Filters and "costs no more than" effects read this, not the
 * amount actually paid.
 */

import type { CardDefinitionMap, CardInstanceId, Cost, GameState } from "./types";

/** The printed Energy and Power cost of `card` now, or 0 if it has no definition. */
export function costOfCard(card: CardInstanceId, state: GameState, defs: CardDefinitionMap): Cost {
  const instance = Object.hasOwn(state.cards, card) ? state.cards[card] : undefined;
  const def =
    instance !== undefined && Object.hasOwn(defs, instance.defId)
      ? defs[instance.defId]
      : undefined;
  return {
    energy: Math.max(0, def?.energyCost ?? 0),
    power: [...(def?.powerCost ?? [])],
  };
}
