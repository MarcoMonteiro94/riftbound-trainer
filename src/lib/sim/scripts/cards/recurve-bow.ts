import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_fury: (:rb_rune_fury:: Attach this to a unit you control.)" */
// Effect Text (136) da unidade equipada: When I attack or defend, deal 2 to an enemy unit here.
export const RECURVE_BOW: CardScript = {
  name: "Recurve Bow",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["fury"] } }],
  effectText: [
    {
      id: "attachedCombatShot",
      kind: "triggered",
      trigger: { event: "combatStarted", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy", location: "here" },
            count: { exact: 1 },
            bind: "enemy",
          },
          { kind: "deal", target: { bound: "enemy" }, amount: 2 },
        ],
      },
    },
  ],
};
