import type { CardScript } from "../schema";

/**
 * "[Empower] :rb_energy_2: (:rb_energy_2:: Empower me. Use only if not Empowered.)
 * [Empowered][>] I have +1 :rb_might: and [Deflect 2]."
 */
export const SOLARI_SUNHAWK: CardScript = {
  name: "Solari Sunhawk",
  abilities: [],
  keywords: [
    { id: "empower", value: { energy: 2 } },
    {
      id: "empowered",
      ability: {
        id: "empoweredText",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "modifyMight", amount: 1 },
            duration: "whileSourceOnBoard",
          },
          {
            affects: "self",
            op: { kind: "grantKeyword", keyword: { id: "deflect", value: 2 } },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
