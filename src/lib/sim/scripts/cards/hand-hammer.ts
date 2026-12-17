import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_calm: (:rb_rune_calm:: Attach this to a unit you control.)" */
// Effect Text (136) da unidade equipada: I have +2 Might while I'm at a battlefield with exactly one other unit you control.
export const HAND_HAMMER: CardScript = {
  name: "Hand Hammer",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["calm"] } }],
  effectText: [
    {
      id: "attachedMightWithOneOther",
      kind: "passive",
      condition: {
        kind: "all",
        conditions: [
          { kind: "source", filter: { type: "unit", location: "battlefield" } },
          {
            kind: "count",
            filter: { type: "unit", controller: "friendly", location: "here", self: false },
            compare: { op: "eq", value: 1 },
          },
        ],
      },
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
