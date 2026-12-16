import type { CardScript } from "../schema";

/**
 * "While I'm at a battlefield, the Energy costs for spells you play is reduced
 * by :rb_energy_1:, to a minimum of :rb_energy_1:."
 */
export const EAGER_APPRENTICE: CardScript = {
  name: "Eager Apprentice",
  abilities: [
    {
      id: "spellDiscountAtBattlefield",
      kind: "passive",
      condition: { kind: "source", filter: { type: "unit", location: "battlefield" } },
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            sourceType: "spell",
            discount: { component: "energy", amount: 1, min: 1 },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
