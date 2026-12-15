import type { CardScript } from "../schema";

/**
 * "[Ambush]. When I attack, [Stun] an enemy unit here."
 */
export const VI_PEACEKEEPER: CardScript = {
  name: "Vi - Peacekeeper",
  abilities: [
    {
      id: "onAttackStunEnemyHere",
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
          { kind: "stun", target: { bound: "enemy" } },
        ],
      },
    },
  ],
  keywords: [{ id: "ambush" }],
};
