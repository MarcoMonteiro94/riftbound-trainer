import type { CardScript } from "../schema";

/**
 * "The next three times you play a unit this turn, draw 1." A Delayed Trigger
 * for this turn limited to three uses.
 */
export const FANFARE: CardScript = {
  name: "Fanfare",
  abilities: [],
  effect: {
    kind: "createDelayed",
    delayed: {
      window: { duration: "thisTurn" },
      ability: {
        id: "nextThreeUnitsDraw",
        kind: "triggered",
        limit: { per: "turn", times: 3 },
        trigger: { event: "cardPlayed", player: "you", filter: { type: "unit" } },
        effect: { kind: "draw", amount: 1 },
      },
    },
  },
};
