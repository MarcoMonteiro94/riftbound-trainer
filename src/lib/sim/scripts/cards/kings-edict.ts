import type { CardScript } from "../schema";

/**
 * "Starting with the next player, each other player chooses a unit you don't
 * control that hasn't been chosen for this spell. Kill those units." In a
 * Duel the next (and only other) player is the opponent; a unit they control
 * is a unit you don't control. With no such unit the choice is skipped.
 */
export const KINGS_EDICT: CardScript = {
  name: "King's Edict",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        when: "resolution",
        chooser: "opponent",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "kill", target: { bound: "unit" } },
    ],
  },
};
