import type { CardScript } from "../schema";

/**
 * "When you play me, choose an opponent. They reveal their hand. Choose a card
 * from it, and they discard that card."
 */
export const MINDFUL_SPLITTER: CardScript = {
  name: "Mindsplitter",
  abilities: [
    {
      id: "onPlayDiscard",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choosePlayer", among: "opponent", bind: "opp" },
          { kind: "revealHand", who: { boundPlayer: { bound: "opp" } }, bind: "hand" },
          {
            kind: "chooseFromHand",
            who: { boundPlayer: { bound: "opp" } },
            filter: { in: { bound: "hand" } },
            count: { exact: 1 },
            bind: "chosen",
          },
          { kind: "discard", who: { boundPlayer: { bound: "opp" } }, target: { bound: "chosen" } },
        ],
      },
    },
  ],
};
