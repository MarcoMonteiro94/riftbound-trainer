import type { CardScript } from "../schema";

/**
 * "If a combat where you are the attacker ends in a tie, recall ALL units
 * instead." The `combatTie` replacement belongs to the gear's controller and
 * applies only when that player is the attacker; the units at that battlefield
 * (the event's battlefield) are recalled to their controllers' Bases, not moved.
 */
export const SYMBOL_OF_THE_SOLARI: CardScript = {
  name: "Symbol of the Solari",
  abilities: [
    {
      id: "tieRecallAll",
      kind: "replacement",
      event: "combatTie",
      filter: {},
      condition: { kind: "attacker" },
      mode: "instead",
      replaceWith: [{ kind: "recall", target: { type: "unit", at: { bound: "event" } } }],
    },
  ],
};
