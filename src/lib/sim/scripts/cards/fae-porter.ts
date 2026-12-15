import type { CardScript } from "../schema";

/**
 * "When I move to a battlefield, you may pay :rb_rune_chaos: to move a unit
 * you control to the same battlefield." The optional cost is the Triggered
 * Ability's base cost (383.3.a–b); `eventLocation: "to"` is that Move's
 * destination.
 */
export const FAE_PORTER: CardScript = {
  name: "Fae Porter",
  abilities: [
    {
      id: "onMovePayMoveAlly",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true, location: "battlefield" } },
      optional: true,
      cost: { power: ["chaos"] },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "move", units: { bound: "unit" }, to: { eventLocation: "to" } },
        ],
      },
    },
  ],
};
