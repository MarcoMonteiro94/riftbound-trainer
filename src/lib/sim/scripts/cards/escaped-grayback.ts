import type { CardScript } from "../schema";

/**
 * "[Empower] — Kill a friendly unit (Pay the cost: Empower me. Use only if not Empowered.)
 * [Empowered][>] I have +2 :rb_might:."
 */
export const ESCAPED_GRAYBACK: CardScript = {
  name: "Escaped Grayback",
  abilities: [],
  keywords: [
    {
      id: "empower",
      value: { kill: { filter: { type: "unit", controller: "friendly" } } },
    },
    {
      id: "empowered",
      ability: {
        id: "empoweredMight",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "modifyMight", amount: 2 },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
