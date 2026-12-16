import type { CardScript } from "../schema";

/** "When I attack, deal damage equal to my Might to an enemy unit here." */
export const YASUO_REMORSEFUL: CardScript = {
  name: "Yasuo - Remorseful",
  abilities: [
    {
      id: "onAttackDealMight",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy", location: "here" },
            count: { exact: 1 },
            bind: "enemy",
          },
          { kind: "deal", target: { bound: "enemy" }, amount: { mightOf: "self" } },
        ],
      },
    },
  ],
};
