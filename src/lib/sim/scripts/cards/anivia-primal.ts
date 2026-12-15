import type { CardScript } from "../schema";

/** "When I attack, deal 3 to all enemy units here." */
export const ANIVIA_PRIMAL: CardScript = {
  name: "Anivia - Primal",
  abilities: [
    {
      id: "onAttackDealThree",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      effect: {
        kind: "deal",
        target: { type: "unit", controller: "enemy", location: "here" },
        amount: 3,
      },
    },
  ],
};
