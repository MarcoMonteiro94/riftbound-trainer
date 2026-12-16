import type { CardScript } from "../schema";

/**
 * "[Accelerate] (You may pay [1][fury] as an additional cost to have me enter ready.)
 * Your conquer effects for conquering here trigger an additional time.
 * When I conquer, [Buff] a friendly unit."
 */
export const RED_BRAMBLEBACK: CardScript = {
  name: "Red Brambleback",
  abilities: [
    {
      id: "extraConquerHere",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "additionalTrigger", event: "scored", method: "conquer", at: "here" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "onConquerBuffFriendly",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "buff", target: { bound: "unit" } },
        ],
      },
    },
  ],
  keywords: [{ id: "accelerate" }],
};
