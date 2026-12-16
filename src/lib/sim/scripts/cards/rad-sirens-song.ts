import type { CardScript } from "../schema";

/**
 * "[Reaction]. Move an enemy unit that moved this turn."
 */
export const SIRENS_SONG: CardScript = {
  name: "Siren's Song",
  abilities: [],
  keywords: [{ id: "reaction" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy", movedThisTurn: true },
        count: { exact: 1 },
        bind: "enemy",
      },
      { kind: "move", units: { bound: "enemy" }, to: "chosen" },
    ],
  },
};
