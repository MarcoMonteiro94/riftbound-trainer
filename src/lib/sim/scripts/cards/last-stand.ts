import type { CardScript } from "../schema";

/** "[Action]. Double a friendly unit's Might this turn. Give it [Temporary]." */
export const LAST_STAND: CardScript = {
  name: "Last Stand",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "double", attribute: "might", target: { bound: "unit" }, duration: "thisTurn" },
      { kind: "grantKeyword", target: { bound: "unit" }, keyword: "temporary" },
    ],
  },
};
