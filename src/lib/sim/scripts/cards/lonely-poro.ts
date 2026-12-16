import type { CardScript } from "../schema";

/** "[Deathknell][>] If I died alone, draw 1." */
export const LONELY_PORO: CardScript = {
  name: "Lonely Poro",
  abilities: [],
  keywords: [
    {
      id: "deathknell",
      ability: {
        id: "deathknellDrawIfAlone",
        kind: "triggered",
        trigger: {
          event: "unitKilled",
          filter: { self: true },
          condition: { kind: "source", filter: { type: "unit", alone: true } },
        },
        effect: { kind: "draw", amount: 1 },
      },
    },
  ],
};
