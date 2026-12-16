import type { CardScript } from "../schema";

/**
 * "[Deflect 2]. [Weaponmaster]. I have +1 Might for each friendly gear."
 */
export const ORNN_FORGE_GOD: CardScript = {
  name: "Ornn - Forge God",
  abilities: [
    {
      id: "mightPerFriendlyGear",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "modifyMight",
            amount: { countOf: { type: "gear", controller: "friendly" } },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "deflect", value: 2 }, { id: "weaponmaster" }],
};
