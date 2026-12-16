import type { CardScript } from "../schema";

/**
 * "When I enter → Return a Chaos or Order card from your trash to your hand." "When I enter" is
 * read as the play trigger (a card only enters the board by being played).
 */
export const BACKWOODS_ASCETIC: CardScript = {
  name: "Backwoods Ascetic",
  abilities: [
    {
      id: "onEnterReturnChaosOrOrder",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: {
              controller: "friendly",
              zone: "trash",
              // Each branch repeats the zone: `anyOf` branches are matched on their own.
              anyOf: [
                { zone: "trash", domain: "chaos" },
                { zone: "trash", domain: "order" },
              ],
            },
            count: { exact: 1 },
            bind: "card",
          },
          { kind: "returnToHand", target: { bound: "card" } },
        ],
      },
    },
  ],
};
