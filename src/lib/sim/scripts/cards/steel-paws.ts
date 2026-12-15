import type { CardScript } from "../schema";

/**
 * "[Deflect]. [Empower] [7]. [Empowered][>] I have +7 Might."
 */
export const STEEL_PAWS: CardScript = {
  name: "Steel Paws",
  abilities: [],
  keywords: [
    { id: "deflect" },
    { id: "empower", value: { energy: 7 } },
    {
      id: "empowered",
      ability: {
        id: "empoweredMight",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "modifyMight", amount: 7 },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
