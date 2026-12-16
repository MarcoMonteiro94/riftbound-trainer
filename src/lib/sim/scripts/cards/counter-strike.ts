import type { CardScript } from "../schema";

/**
 * "[Reaction]. Choose a unit. The next time that unit would be dealt damage
 * this turn, prevent it. Draw 1."
 */
export const COUNTER_STRIKE: CardScript = {
  name: "Counter Strike",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "prevent", target: { bound: "unit" }, amount: "all", duration: "thisTurn" },
      { kind: "draw", amount: 1 },
    ],
  },
};
