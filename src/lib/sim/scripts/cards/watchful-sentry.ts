import type { CardScript } from "../schema";

/** "[Deathknell] — Draw 1." */
export const WATCHFUL_SENTRY: CardScript = {
  name: "Watchful Sentry",
  abilities: [],
  keywords: [
    {
      id: "deathknell",
      ability: {
        id: "deathknellDraw",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: { kind: "draw", amount: 1 },
      },
    },
  ],
};
