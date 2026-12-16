import type { CardScript } from "../schema";

/** "Ready your units and give them +3 Might this turn." */
export const RAUCOUS_ANTHEM: CardScript = {
  name: "Raucous Anthem",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "ready", target: { type: "unit", controller: "friendly" } },
      {
        kind: "giveMight",
        target: { type: "unit", controller: "friendly" },
        amount: 3,
        duration: "thisTurn",
      },
    ],
  },
};
