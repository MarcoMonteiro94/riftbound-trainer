import type { CardScript } from "../schema";

/** "[Deathknell] — Play a Gold gear token exhausted." */
export const HONEST_BROKER: CardScript = {
  name: "Honest Broker",
  abilities: [],
  keywords: [
    {
      id: "deathknell",
      ability: {
        id: "deathknellGold",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
      },
    },
  ],
};
