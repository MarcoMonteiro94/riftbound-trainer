import type { CardScript } from "../schema";

/**
 * "[Empower] :rb_energy_3::rb_rune_order: (:rb_energy_3::rb_rune_order:: Empower me.
 * Use only if not Empowered.) [Empowered][>] Your units that are [Empowered]
 * have +2 :rb_might: (including me)."
 */
export const AUROK_GENERAL: CardScript = {
  name: "Aurok General",
  abilities: [],
  keywords: [
    { id: "empower", value: { energy: 3, power: ["order"] } },
    {
      id: "empowered",
      ability: {
        id: "empoweredUnitsMight",
        kind: "passive",
        effects: [
          {
            affects: { type: "unit", controller: "friendly", empowered: true },
            op: { kind: "modifyMight", amount: 2 },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
