import type { CardScript } from "../schema";

/**
 * "When I conquer, play a 0 :rb_might: Shadow Clone unit token to your base.
 * [Action][>] :rb_energy_1::rb_rune_chaos:: Move me and a Shadow Clone you
 * control to each other's locations."
 */
export const ZED_WITHOUT_A_SOUND: CardScript = {
  name: "Zed - Without a Sound",
  abilities: [
    {
      id: "onConquerPlayShadowClone",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: { kind: "playToken", token: "Shadow Clone", count: 1, location: "base" },
    },
    {
      id: "swapWithShadowClone",
      kind: "activated",
      keywords: [{ id: "action" }],
      cost: { energy: 1, power: ["chaos"] },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly", name: "Shadow Clone" },
            count: { exact: 1 },
            bind: "clone",
          },
          {
            kind: "move",
            units: "self",
            to: { locationOf: { bound: "clone" } },
            bindFrom: "origin",
          },
          {
            kind: "move",
            units: { bound: "clone" },
            to: { boundLocation: "origin" },
          },
        ],
      },
    },
  ],
};
