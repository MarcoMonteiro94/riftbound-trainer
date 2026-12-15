import type { CardScript } from "../schema";

/** "[Deathknell][>] Deal 4 to an enemy unit." */
export const RUINED_REX: CardScript = {
  name: "Ruined Rex",
  abilities: [],
  keywords: [
    {
      id: "deathknell",
      ability: {
        id: "deathknellDealFour",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "unit", controller: "enemy" },
              count: { exact: 1 },
              bind: "target",
            },
            { kind: "deal", target: { bound: "target" }, amount: 4 },
          ],
        },
      },
    },
  ],
};
