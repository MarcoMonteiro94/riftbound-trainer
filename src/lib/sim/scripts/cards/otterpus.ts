import type { CardScript } from "../schema";

/**
 * "If a player would score 1 point from conquering or holding during their
 * first or second turn, they draw 1 instead."
 */
export const OTTERPUS: CardScript = {
  name: "Otterpus",
  abilities: [
    {
      id: "drawInsteadOfEarlyPoint",
      kind: "replacement",
      event: "wouldScore",
      filter: {},
      condition: {
        kind: "eventPlayerTurn",
        compare: { op: "lte", value: 2 },
      },
      mode: "instead",
      replaceWith: [{ kind: "draw", amount: 1, who: "eventPlayer" }],
    },
  ],
};
