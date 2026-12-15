import type { CardScript } from "../schema";

/**
 * "[Empower] costs of your units here cost :rb_energy_1: or
 * :rb_rune_rainbow: less." The modifier is limited to the [Empower] ability
 * (`abilityKeyword: "empower"`) of friendly units at this battlefield; the
 * controller chooses Energy or Power when paying (356.4.c).
 */
export const RISEN_ALTAR: CardScript = {
  name: "Risen Altar",
  abilities: [
    {
      id: "empowerCostsLessHere",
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
            abilityKeyword: "empower",
            onlyCards: { type: "unit", controller: "friendly", location: "here" },
            discount: { component: "either", amount: 1 },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
