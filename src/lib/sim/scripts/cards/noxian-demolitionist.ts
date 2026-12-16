import type { CardScript } from "../schema";

/**
 * "When I conquer, you may kill a gear with Energy cost no more than my Might."
 */
export const NOXIAN_DEMOLITIONIST: CardScript = {
  name: "Noxian Demolitionist",
  abilities: [
    {
      id: "onConquerMayKillGear",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "gear", costAtMostMightOf: "self" },
              count: { exact: 1 },
              bind: "gear",
            },
            { kind: "kill", target: { bound: "gear" } },
          ],
        },
      },
    },
  ],
};
