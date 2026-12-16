import type { CardScript } from "../schema";

/** "The first time a friendly unit dies each turn, draw 1." */
export const WRAITH_OF_ECHOES: CardScript = {
  name: "Wraith of Echoes",
  abilities: [
    {
      id: "firstFriendlyDeathDraw",
      kind: "triggered",
      trigger: {
        event: "unitKilled",
        filter: { type: "unit", controller: "friendly" },
        first: true,
      },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
