import type { CardScript } from "../schema";

/**
 * "[Empower] — :rb_energy_1: or :rb_rune_body: (Pay either cost: Empower me.
 * Use only if not Empowered.) [Empowered][>] I have +1 :rb_might:."
 */
export const LEGION_MARAUDER: CardScript = {
  name: "Legion Marauder",
  abilities: [],
  keywords: [
    {
      id: "empower",
      value: { energy: 1 },
      alternativeCosts: [{ power: ["body"] }],
    },
    {
      id: "empowered",
      ability: {
        id: "empoweredMight",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "modifyMight", amount: 1 },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
