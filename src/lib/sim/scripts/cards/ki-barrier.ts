import type { CardScript } from "../schema";

/**
 * "[Reaction]. Choose a unit. Prevent the next 7 damage that would be dealt
 * to it this turn."
 */
export const KI_BARRIER: CardScript = {
  name: "Ki Barrier",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "prevent", target: { bound: "unit" }, amount: 7, duration: "thisTurn" },
    ],
  },
};
