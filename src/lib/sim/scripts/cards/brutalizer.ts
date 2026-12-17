import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_calm: (:rb_rune_calm:: Attach this to a unit you control.)" */
// Effect Text (136) da unidade equipada: if this was attached to me this turn, I have an additional +2 Might.
export const BRUTALIZER: CardScript = {
  name: "Brutalizer",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["calm"] } }],
  effectText: [
    {
      id: "attachedThisTurnMight",
      kind: "passive",
      condition: { kind: "attachedThisTurn" },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyMight", amount: 2 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
