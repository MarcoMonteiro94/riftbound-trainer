import type { CardScript } from "../schema";

/**
 * "Opponents can't play spells this turn. Move a friendly unit to an occupied
 * enemy battlefield."
 */
export const CATACLYSM: CardScript = {
  name: "Cataclysm",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "restrictPlayer", player: "opponent", action: "playSpell", duration: "thisTurn" },
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "move",
        units: { bound: "unit" },
        to: "chosen",
        filter: { controller: "enemy", occupied: true },
      },
    ],
  },
};
