import type { CardScript } from "../schema";

export const NOXUS_HOPEFUL: CardScript = {
  name: "Noxus Hopeful",
  abilities: [],
  keywords: [
    {
      id: "legion",
      ability: {
        id: "legionDiscount",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "modifyCost", energy: -2 },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
