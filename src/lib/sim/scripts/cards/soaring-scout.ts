import type { CardScript } from "../schema";

/** "[Deathknell] — Channel 1 rune exhausted." */
export const SOARING_SCOUT: CardScript = {
  name: "Soaring Scout",
  abilities: [],
  keywords: [
    {
      id: "deathknell",
      ability: {
        id: "deathknellChannel",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: { kind: "channel", amount: 1, exhausted: true },
      },
    },
  ],
};
