import type { CardScript } from "../schema";

/**
 * "Your Mechs have +1 :rb_might: (including me). / When I hold, play a 3
 * :rb_might: Mech unit token to your base."
 */
export const RUMBLE_SCRAPPER: CardScript = {
  name: "Rumble - Scrapper",
  abilities: [
    {
      id: "friendlyMechsMight",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", tags: ["Mech"] },
          op: { kind: "modifyMight", amount: 1 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "onHoldPlayMech",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: { kind: "playToken", token: "Mech", count: 1, location: "base" },
    },
  ],
};
