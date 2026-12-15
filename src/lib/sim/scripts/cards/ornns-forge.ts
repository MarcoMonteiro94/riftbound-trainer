import type { CardScript } from "../schema";

/**
 * "While you control this battlefield, the first friendly non-token gear
 * played each turn costs :rb_energy_1: less." The modifier applies only to a
 * gear card played when no other non-token gear was played this turn.
 */
export const ORNNS_FORGE: CardScript = {
  name: "Ornn's Forge",
  abilities: [
    {
      id: "firstGearCostsLess",
      kind: "passive",
      condition: {
        kind: "source",
        filter: { type: "battlefield", controller: "friendly" },
      },
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            firstPlayedThisTurn: { type: "gear", token: false },
            discount: { amount: 1 },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
