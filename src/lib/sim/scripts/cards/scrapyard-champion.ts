import type { CardScript } from "../schema";

/** "[Legion] — When you play me, discard 2, then draw 2." */
export const SCRAPYARD_CHAMPION: CardScript = {
  name: "Scrapyard Champion",
  abilities: [],
  keywords: [
    {
      id: "legion",
      ability: {
        id: "legionLoot",
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true } },
        effect: {
          kind: "sequence",
          steps: [
            { kind: "discard", amount: 2 },
            { kind: "draw", amount: 2 },
          ],
        },
      },
    },
  ],
};
