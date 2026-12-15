import type { CardScript } from "../schema";

/** "Your token units have +1 :rb_might:." */
export const SOUL_SHEPHERD: CardScript = {
  name: "Soul Shepherd",
  abilities: [
    {
      id: "friendlyTokensMight",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", token: true },
          op: { kind: "modifyMight", amount: 1 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
