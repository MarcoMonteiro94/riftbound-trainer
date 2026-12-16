import type { CardScript } from "../schema";

/** "At the start of each player's Beginning Phase, deal 1 to each unit here." */
export const FROZEN_FORTRESS: CardScript = {
  name: "Frozen Fortress",
  abilities: [
    {
      id: "beginningDealHere",
      kind: "triggered",
      trigger: { event: "phaseStarted", phase: "beginning" },
      effect: {
        kind: "deal",
        target: { type: "unit", location: "here" },
        amount: 1,
      },
    },
  ],
};
