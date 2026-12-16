import type { CardScript } from "../schema";

/**
 * "[Ambush]. As an additional cost to play me, kill a Bird, Cat, Dog, or Poro
 * you control. You may play me to its battlefield (even if you don't have
 * other units there)."
 */
export const STALKING_WOLF: CardScript = {
  name: "Stalking Wolf",
  abilities: [
    {
      id: "playToKilledBattlefield",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "permission",
            toLocation: "battlefield",
            types: ["unit"],
            locationOfPaidCost: "kill",
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "ambush" }],
  additionalCosts: [
    {
      id: "kill",
      bind: "killed",
      cost: {
        kill: {
          count: 1,
          filter: {
            type: "unit",
            controller: "friendly",
            anyOf: [
              { type: "unit", tags: ["Bird"] },
              { type: "unit", tags: ["Cat"] },
              { type: "unit", tags: ["Dog"] },
              { type: "unit", tags: ["Poro"] },
            ],
          },
        },
      },
    },
  ],
};
