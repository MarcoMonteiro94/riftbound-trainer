import type { CardScript } from "../schema";

/**
 * "[Deflect]. [Tank]. I don't deal combat damage."
 */
export const GALIO_INDEFATIGABLE: CardScript = {
  name: "Galio - Indefatigable",
  abilities: [
    {
      id: "noCombatDamage",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "restriction", action: "dealCombatDamage" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "deflect" }, { id: "tank" }],
};
