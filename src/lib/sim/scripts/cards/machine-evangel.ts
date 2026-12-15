import type { CardScript } from "../schema";

/** "[Deathknell] — Play three 1 Might Recruit unit tokens into your base." */
export const MACHINE_EVANGEL: CardScript = {
  name: "Machine Evangel",
  abilities: [],
  keywords: [
    {
      id: "deathknell",
      ability: {
        id: "deathknellRecruit",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: { kind: "playToken", token: "Recruit", count: 3, location: "base" },
      },
    },
  ],
};
