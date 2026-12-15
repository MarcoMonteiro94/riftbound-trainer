import type { CardScript } from "../schema";

/** "[Action]. Give a unit [Assault 3] this turn." Any unit, friendly or enemy. */
export const CLEAVE: CardScript = {
  name: "Cleave",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      {
        kind: "grantKeyword",
        target: { bound: "unit" },
        keyword: "assault",
        value: 3,
        duration: "thisTurn",
      },
    ],
  },
};
