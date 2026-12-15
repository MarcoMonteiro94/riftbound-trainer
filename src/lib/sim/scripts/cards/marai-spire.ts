import type { CardScript } from "../schema";

/**
 * "While you control this battlefield, friendly [Repeat] costs cost
 * :rb_energy_1: less." A `modifyCost` with `appliesTo: "repeat"` discounts
 * only the Repeat's additional cost, never the spell's own cost.
 */
export const MARAI_SPIRE: CardScript = {
  name: "Marai Spire",
  abilities: [
    {
      id: "friendlyRepeatCostsLess",
      kind: "passive",
      condition: {
        kind: "source",
        filter: { type: "battlefield", controller: "friendly" },
      },
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "modifyCost", appliesTo: "repeat", discount: { amount: 1 } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
