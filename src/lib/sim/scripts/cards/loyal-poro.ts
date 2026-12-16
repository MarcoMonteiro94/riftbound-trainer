import type { CardScript } from "../schema";

/**
 * "[Deathknell] — If I didn't die alone, draw 1. (I wasn't alone if there were
 * other friendly units here.)"
 */
export const LOYAL_PORO: CardScript = {
  name: "Loyal Poro",
  abilities: [],
  keywords: [
    {
      id: "deathknell",
      ability: {
        id: "deathknellNotAloneDraw",
        kind: "triggered",
        trigger: {
          event: "unitKilled",
          filter: { self: true },
          condition: {
            kind: "countAtLocation",
            filter: { type: "unit", controller: "friendly", not: { self: true } },
            compare: { op: "gte", value: 1 },
          },
        },
        effect: { kind: "draw", amount: 1 },
      },
    },
  ],
};
