import type { CardScript } from "../schema";

/** "[Unique]. [Equip] :rb_rune_rainbow:." */
// Effect Text (136) da unidade equipada: Your spells and abilities deal 3 Bonus Damage (while this is attached).
export const RABADONS_DEATHCROWN: CardScript = {
  name: "Rabadon's Deathcrown",
  abilities: [],
  keywords: [{ id: "unique" }, { id: "equip", value: { power: ["A"] } }],
  effectText: [
    {
      id: "attachedBonusDamage",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "bonusDamage", amount: 3 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
