import type { CardScript } from "../schema";

/** "[Deathknell] Play a 1 Might Bird unit token with [Deflect] to your base." */
export const HUNTING_DOG: CardScript = {
  name: "Hunting Dog",
  abilities: [],
  keywords: [
    {
      id: "deathknell",
      ability: {
        id: "deathknellPlayBird",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: {
          kind: "playToken",
          token: "Bird",
          count: 1,
          location: "base",
          keywords: [{ id: "deflect" }],
        },
      },
    },
  ],
};
