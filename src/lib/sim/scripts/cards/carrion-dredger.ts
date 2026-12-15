import type { CardScript } from "../schema";

/** "[Deathknell][>] Play a 1 :rb_might: Bird unit token with [Deflect] to your base." */
export const CARRION_DREDGER: CardScript = {
  name: "Carrion Dredger",
  abilities: [],
  keywords: [
    {
      id: "deathknell",
      ability: {
        id: "deathknellBird",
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
