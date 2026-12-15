import type { CardScript } from "../schema";

/**
 * "[Empower] — Discard 1. [Empowered][>] I have +1 :rb_might:."
 */
export const PUNCHING_PORO: CardScript = {
  name: "Punching Poro",
  abilities: [],
  keywords: [
    { id: "empower", value: { discard: { count: 1 } } },
    {
      id: "empowered",
      ability: {
        id: "empoweredMight",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "modifyMight", amount: 1 },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
