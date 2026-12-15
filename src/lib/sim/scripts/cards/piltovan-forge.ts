import type { CardScript } from "../schema";

/**
 * "While you control this battlefield, the first friendly gear activated
 * ability played each turn costs :rb_energy_1: less." The modifier applies to
 * the first activated ability of a friendly gear this turn (tracked in
 * `activatedAbilitiesThisTurn`), not to gear cards played.
 */
export const PILTOVAN_FORGE: CardScript = {
  name: "Piltovan Forge",
  abilities: [
    {
      id: "firstGearAbilityCostsLess",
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
            appliesTo: "activated",
            firstPlayedThisTurn: { type: "gear", controller: "friendly" },
            discount: { amount: 1 },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
