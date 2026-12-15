import type { CardScript } from "../schema";

/** "[Shield]. When I attack, stun an enemy unit here." */
export const LEONA_DETERMINED: CardScript = {
  name: "Leona - Determined",
  abilities: [
    {
      id: "onAttackStun",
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
  keywords: [{ id: "shield" }],
};
