import type { CardScript } from "../schema";

/**
 * "[Hidden]. When you play me, you may return another unit at a battlefield
 * with 3 :rb_might: or less to its owner's hand."
 */
export const WINDSINGER: CardScript = {
  name: "Windsinger",
  abilities: [
    {
      id: "onPlayMayReturnSmallUnit",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: {
                type: "unit",
                location: "battlefield",
                self: false,
                might: { op: "lte", value: 3 },
              },
              count: { exact: 1 },
              bind: "unit",
            },
            { kind: "returnToHand", target: { bound: "unit" } },
          ],
        },
      },
    },
  ],
  keywords: [{ id: "hidden" }],
};
