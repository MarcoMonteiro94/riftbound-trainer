import type { CardScript } from "../schema";

/**
 * "When you play a unit during a showdown, you may exhaust this to draw 1."
 * The Triggered Ability is optional and pays `exhaustSelf` as its base cost.
 */
export const FRESH_BEANS: CardScript = {
  name: "Fresh Beans",
  abilities: [
    {
      id: "onUnitPlayedDuringShowdown",
      kind: "triggered",
      optional: true,
      trigger: {
        event: "cardPlayed",
        filter: { type: "unit", controller: "friendly" },
        condition: { kind: "showdown" },
      },
      cost: { exhaustSelf: true },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
