import type { CardScript } from "../schema";

/**
 * "[Action]. Give a unit [Assault] this turn equal to its Might."
 */
export const BRAWL: CardScript = {
  name: "Brawl",
  abilities: [],
  keywords: [{ id: "action" }],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      {
        kind: "grantKeyword",
        target: { bound: "unit" },
        keyword: "assault",
        value: { mightOf: { bound: "unit" } },
        duration: "thisTurn",
      },
    ],
  },
};
