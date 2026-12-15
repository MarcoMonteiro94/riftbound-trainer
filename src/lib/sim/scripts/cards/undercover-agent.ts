import type { CardScript } from "../schema";

/** "[Deathknell] — Discard 2, then draw 2." */
export const UNDERCOVER_AGENT: CardScript = {
  name: "Undercover Agent",
  keywords: [
    {
      id: "deathknell",
      ability: {
        id: "deathknellLoot",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: {
          kind: "sequence",
          steps: [
            { kind: "discard", amount: 2 },
            { kind: "draw", amount: 2 },
          ],
        },
      },
    },
  ],
  abilities: [],
};
