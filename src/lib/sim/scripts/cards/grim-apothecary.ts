import type { CardScript } from "../schema";

/**
 * "[Ambush]. When you play me, you may return a friendly unit at a battlefield
 * to its owner's hand."
 */
export const GRIM_APOTHECARY: CardScript = {
  name: "Grim Apothecary",
  abilities: [
    {
      id: "onPlayMayReturnBattlefieldUnit",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "unit", controller: "friendly", location: "battlefield" },
              count: { exact: 1 },
              bind: "unit",
            },
            { kind: "returnToHand", target: { bound: "unit" } },
          ],
        },
      },
    },
  ],
  keywords: [{ id: "ambush" }],
};
