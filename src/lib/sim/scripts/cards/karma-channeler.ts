import type { CardScript } from "../schema";

/**
 * "[Vision]. When you recycle one or more cards, buff a friendly unit."
 * (Runes are not cards: a recycled rune does not trigger.)
 */
export const KARMA_CHANNELER: CardScript = {
  name: "Karma - Channeler",
  abilities: [
    {
      id: "onRecycleBuff",
      kind: "triggered",
      trigger: { event: "recycled", player: "you" },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "buff", target: { bound: "unit" } },
        ],
      },
    },
  ],
  keywords: [{ id: "vision" }],
};
