import type { CardScript } from "../schema";

/** "When I attack, deal 1 to an enemy unit here." (383.4.e) */
export const CRACKSHOT_CORSAIR: CardScript = {
  name: "Crackshot Corsair",
  abilities: [
    {
      id: "onAttackDeal",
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
          { kind: "deal", target: { bound: "enemy" }, amount: 1 },
        ],
      },
    },
  ],
};
