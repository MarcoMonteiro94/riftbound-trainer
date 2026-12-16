import type { CardScript } from "../schema";

/**
 * "While I'm in combat, friendly spells cost [1][A] less to a minimum of [1],
 * and enemy spells cost [1][A] more."
 */
export const VEX_CHEERLESS: CardScript = {
  name: "Vex - Cheerless",
  abilities: [
    {
      id: "inCombatSpellCosts",
      kind: "passive",
      condition: { kind: "source", filter: { inCombat: true } },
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
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            sourceType: "spell",
            discount: { component: "power", amount: 1 },
          },
          duration: "whileSourceOnBoard",
        },
        {
          affects: { player: "opponent" },
          op: {
            kind: "modifyCost",
            sourceType: "spell",
            increase: { energy: 1, power: ["A"] },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
