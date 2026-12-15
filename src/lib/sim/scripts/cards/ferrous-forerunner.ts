import type { CardScript } from "../schema";

/** "[Deathknell] — Play two 3 Might Mech unit tokens to your base." */
export const FERROUS_FORERUNNER: CardScript = {
  name: "Ferrous Forerunner",
  abilities: [],
  keywords: [
    {
      id: "deathknell",
      ability: {
        id: "deathknellMechs",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: { kind: "playToken", token: "Mech", count: 2, location: "base" },
      },
    },
  ],
};
