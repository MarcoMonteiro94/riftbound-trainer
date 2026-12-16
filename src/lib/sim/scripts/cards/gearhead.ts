import type { CardScript } from "../schema";

/**
 * "[Accelerate]. Each Equipment attached to me gives double its base Might
 * bonus." The attached Equipment already adds its printed `mightBonus` in layer
 * 4; the passive adds the same sum again for this unit only.
 */
export const GEARHEAD: CardScript = {
  name: "Gearhead",
  abilities: [
    {
      id: "doubleAttachedMightBonus",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "modifyMight", amount: { attachmentMightOf: "self" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "accelerate" }],
};
