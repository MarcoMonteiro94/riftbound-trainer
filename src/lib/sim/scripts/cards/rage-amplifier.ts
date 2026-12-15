import type { CardScript } from "../schema";

/**
 * "[Empower] :rb_energy_6::rb_rune_fury:. Your units have +1 :rb_might:.
 * If I'm [Empowered], they have +2 :rb_might: instead."
 */
export const RAGE_AMPLIFIER: CardScript = {
  name: "Rage Amplifier",
  abilities: [
    {
      id: "unitsMight",
      kind: "passive",
      condition: { kind: "not", condition: { kind: "sourceEmpowered" } },
      effects: [
        {
          affects: { type: "unit", controller: "friendly" },
          op: { kind: "modifyMight", amount: 1 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "empoweredUnitsMight",
      kind: "passive",
      condition: { kind: "sourceEmpowered" },
      effects: [
        {
          affects: { type: "unit", controller: "friendly" },
          op: { kind: "modifyMight", amount: 2 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "empower", value: { energy: 6, power: ["fury"] } }],
};
