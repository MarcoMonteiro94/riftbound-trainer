import type { CardScript } from "../schema";

/** "Your Mechs have [Shield]. (+1 :rb_might: while they're defenders.)" */
export const RUMBLE_MECHANIZED_MENACE: CardScript = {
  name: "Rumble - Mechanized Menace",
  abilities: [
    {
      id: "friendlyMechsShield",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", tags: ["Mech"] },
          op: { kind: "grantKeyword", keyword: { id: "shield" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
