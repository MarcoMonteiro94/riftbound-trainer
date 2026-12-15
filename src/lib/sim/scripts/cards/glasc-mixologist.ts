import type { CardScript } from "../schema";

/**
 * "[Deathknell] — You may play a unit with cost no more than [3] and no more
 * than one Power from your trash, ignoring its cost."
 */
export const GLASC_MIXOLOGIST: CardScript = {
  name: "Glasc Mixologist",
  abilities: [],
  keywords: [
    {
      id: "deathknell",
      ability: {
        id: "deathknellPlayUnit",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        optional: true,
        effect: {
          kind: "playCardFrom",
          from: "trash",
          filter: {
            type: "unit",
            cost: { op: "lte", value: 3 },
            powerCost: { op: "lte", value: 1 },
          },
          cost: { ignore: { all: true } },
        },
      },
    },
  ],
};
