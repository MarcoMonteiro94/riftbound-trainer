import type { CardScript } from "../schema";

/**
 * "Your Sand Soldiers have [Weaponmaster]. [E], [Exhaust]: Play a 2 Might
 * Sand Soldier unit token to your base. Use only if you've played an Equipment
 * this turn."
 */
export const AZIR_EMPEROR_OF_THE_SANDS: CardScript = {
  name: "Azir - Emperor of the Sands",
  abilities: [
    {
      id: "sandSoldiersWeaponmaster",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", name: "Sand Soldier" },
          op: { kind: "grantKeyword", keyword: { id: "weaponmaster" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "playSandSoldierAfterEquipment",
      kind: "activated",
      cost: { energy: 1, exhaustSelf: true },
      condition: {
        kind: "playedThisTurn",
        whose: "you",
        tag: "Equipment",
        compare: { op: "gte", value: 1 },
      },
      effect: {
        kind: "playToken",
        token: "Sand Soldier",
        count: 1,
        location: "base",
      },
    },
  ],
};
