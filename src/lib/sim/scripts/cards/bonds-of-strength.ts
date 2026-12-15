import type { CardScript } from "../schema";

/** "[Reaction]. [Repeat] [2]. Give two friendly units each +1 Might this turn." */
export const BONDS_OF_STRENGTH: CardScript = {
  name: "Bonds of Strength",
  abilities: [],
  keywords: [{ id: "repeat", value: { energy: 2 } }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 2 },
        bind: "units",
      },
      { kind: "giveMight", target: { bound: "units" }, amount: 1, duration: "thisTurn" },
    ],
  },
};
