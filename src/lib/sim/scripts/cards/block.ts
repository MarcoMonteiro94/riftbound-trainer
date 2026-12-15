import type { CardScript } from "../schema";

/**
 * "[Hidden]. [Action]. Give a unit [Shield 3] and [Tank] this turn." [Action] comes from the
 * printed card; [Hidden] is a prerequisite keyword, so the script carries it.
 */
export const BLOCK: CardScript = {
  name: "Block",
  abilities: [],
  keywords: [{ id: "hidden" }],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      {
        kind: "grantKeyword",
        target: { bound: "unit" },
        keyword: "shield",
        value: 3,
        duration: "thisTurn",
      },
      {
        kind: "grantKeyword",
        target: { bound: "unit" },
        keyword: "tank",
        duration: "thisTurn",
      },
    ],
  },
};
