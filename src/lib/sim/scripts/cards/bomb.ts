import type { CardScript } from "../schema";

/**
 * Token Bomb (187): "[Deploy]. [Deathknell] Deal 2 to an enemy unit here and
 * kill all other Bombs you control here."
 */
export const BOMB: CardScript = {
  name: "Bomb",
  abilities: [],
  keywords: [
    { id: "deploy" },
    {
      id: "deathknell",
      ability: {
        id: "bombDeathknell",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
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
            {
              kind: "kill",
              target: {
                type: "gear",
                controller: "friendly",
                tags: ["Bomb"],
                location: "here",
                not: { self: true },
              },
            },
          ],
        },
      },
    },
  ],
};
