import type { CardScript } from "../schema";

/**
 * "[Action]. Give friendly units +2 Might this turn." No target: it reads every friendly unit
 * when it resolves (at the base and at battlefields).
 */
export const DECISIVE_STRIKE: CardScript = {
  name: "Decisive Strike",
  abilities: [],
  effect: {
    kind: "giveMight",
    target: { type: "unit", controller: "friendly" },
    amount: 2,
    duration: "thisTurn",
  },
};
