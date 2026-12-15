import type { CardScript } from "../schema";

/**
 * "Your spells that choose me cost :rb_energy_1: or :rb_rune_rainbow: less."
 * The discount applies to spells controlled by Irelia's controller that chose
 * her as a target; its controller picks Energy or Power when paying (356.4.c).
 */
export const IRELIA_GRACEFUL: CardScript = {
  name: "Irelia - Graceful",
  abilities: [
    {
      id: "spellsChoosingMeCostLess",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            choosesSource: true,
            sourceType: "spell",
            discount: { component: "either", amount: 1 },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
