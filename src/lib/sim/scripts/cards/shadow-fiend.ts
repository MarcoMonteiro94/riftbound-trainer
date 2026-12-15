import type { CardScript } from "../schema";

/** "[Empower] :rb_energy_2::rb_rune_fury:. [Empowered][>] I have [Assault 3]." */
export const SHADOW_FIEND: CardScript = {
  name: "Shadow Fiend",
  abilities: [],
  keywords: [
    { id: "empower", value: { energy: 2, power: ["fury"] } },
    {
      id: "empowered",
      ability: {
        id: "empoweredAssault",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "grantKeyword", keyword: { id: "assault", value: 3 } },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
