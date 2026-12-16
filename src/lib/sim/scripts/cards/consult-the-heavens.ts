import type { CardScript } from "../schema";

/**
 * "[Reaction]. Give a unit [Shield 2] this turn. [Predict]."
 */
export const CONSULT_THE_HEAVENS: CardScript = {
  name: "Consult the Heavens",
  abilities: [],
  keywords: [{ id: "reaction" }],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      {
        kind: "grantKeyword",
        target: { bound: "unit" },
        keyword: "shield",
        value: 2,
        duration: "thisTurn",
      },
      { kind: "predict", amount: 1 },
    ],
  },
};
