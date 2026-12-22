/**
 * Rule modifier: a card that would go to a player's Trash from anywhere other
 * than their Main Deck is Banished instead (Endless Riches). The effect is a
 * passive `replaceTrash` on that player; this helper decides the destination
 * for the engine paths that send a card to the Trash.
 */

import { activeEffects, definitionsMayHavePassiveOp } from "./dsl/passives";
import { REPLACE_TRASH_EFFECTS } from "./effect-filters";
import type { EffectProvider } from "./layers";
import type { CardDefinitionMap, GameState, Seat } from "./types";

/** The zone a card owned by `seat` goes to when it would go to the Trash. */
export function trashZoneFor(
  state: GameState,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[],
  seat: Seat,
): "trash" | "banishment" {
  if (
    !definitionsMayHavePassiveOp(defs, "replaceTrash") &&
    !state.effects.some((effect) => effect.op.kind === "replaceTrash") &&
    state.delayed.length === 0
  ) {
    return "trash";
  }
  const replaced = activeEffects(state, defs, providers, REPLACE_TRASH_EFFECTS).some(
    (effect) => effect.op.kind === "replaceTrash" && effect.target === seat,
  );
  return replaced ? "banishment" : "trash";
}
