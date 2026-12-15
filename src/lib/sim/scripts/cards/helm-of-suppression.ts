import type { CardScript } from "../schema";

/**
 * "[Empower] :rb_energy_4::rb_rune_calm: (:rb_energy_4::rb_rune_calm:: Empower this.)
 * Opponents' spells cost :rb_energy_1: more. If this is [Empowered], they cost
 * :rb_energy_1::rb_rune_rainbow: more instead."
 */
export const HELM_OF_SUPPRESSION: CardScript = {
  name: "Helm of Suppression",
  abilities: [
    {
      id: "opponentSpellsCostMore",
      kind: "passive",
      condition: { kind: "not", condition: { kind: "sourceEmpowered" } },
      effects: [
        {
          affects: { player: "opponent" },
          op: { kind: "modifyCost", sourceType: "spell", increase: { energy: 1 } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "empoweredOpponentSpellsCostMore",
      kind: "passive",
      condition: { kind: "sourceEmpowered" },
      effects: [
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
  keywords: [{ id: "empower", value: { energy: 4, power: ["calm"] } }],
};
