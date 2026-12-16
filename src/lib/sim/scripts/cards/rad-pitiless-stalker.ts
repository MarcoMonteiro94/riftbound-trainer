import type { CardScript } from "../schema";

/** "[E]: [Stun] an enemy unit." */
export const PITILESS_STALKER: CardScript = {
  name: "Pitiless Stalker",
  abilities: [
    {
      id: "exhaustStunEnemy",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy" },
            count: { exact: 1 },
            bind: "enemy",
          },
          { kind: "stun", target: { bound: "enemy" } },
        ],
      },
    },
  ],
};
