import type { CardScript } from "../schema";

/**
 * "Your Equipment each give [Assault]. (+1 Might while equipped unit is an
 * attacker.)" Each friendly Equipment gains its own passive that gives Assault
 * to the unit it is attached to, so the instances add up (807.2).
 */
export const LUCIAN_PURIFIER: CardScript = {
  name: "Lucian - Purifier",
  abilities: [
    {
      id: "equipmentGiveAssault",
      kind: "passive",
      effects: [
        {
          affects: { type: "gear", controller: "friendly", tags: ["Equipment"], attached: true },
          op: {
            kind: "grantAbility",
            ability: {
              id: "equippedUnitAssault",
              kind: "passive",
              effects: [
                {
                  affects: { type: "unit", hasAttached: "self" },
                  op: { kind: "grantKeyword", keyword: { id: "assault" } },
                  duration: "whileSourceOnBoard",
                },
              ],
            },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
