import type { CardScript } from "../schema";

/**
 * "[Hunt]. When I attack, you may spend 3 XP to deal damage equal to my Might
 * to an enemy unit here."
 */
export const KHAZIX_EVOLVING_HUNTER: CardScript = {
  name: "Kha'Zix - Evolving Hunter",
  abilities: [
    {
      id: "onAttackSpendXpDealDamage",
      kind: "triggered",
      optional: true,
      cost: { spendXp: 3 },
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
  keywords: [{ id: "hunt" }],
};
