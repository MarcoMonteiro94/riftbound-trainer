import type { CardScript } from "../schema";

/**
 * "[Action][>] Exhaust a unit you control, :rb_exhaust:: Move a different
 * unit you control to the location of the unit you exhausted to pay for this
 * ability." The exhausted unit is chosen in step 2 and bound as `cost:exhaust`
 * for the effect.
 */
export const FORGOTTEN_SIGNPOST: CardScript = {
  name: "Forgotten Signpost",
  abilities: [
    {
      id: "moveToExhaustedUnitLocation",
      kind: "activated",
      keywords: [{ id: "action" }],
      cost: {
        exhaustSelf: true,
        exhaust: { filter: { type: "unit", controller: "friendly" } },
      },
      effect: {
        kind: "move",
        units: {
          type: "unit",
          controller: "friendly",
          not: { in: { bound: "cost:exhaust" } },
        },
        to: { locationOf: { bound: "cost:exhaust" } },
      },
    },
  ],
};
