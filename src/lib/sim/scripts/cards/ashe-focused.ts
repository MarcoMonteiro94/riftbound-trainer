import type { CardScript } from "../schema";

/**
 * "When you play me, choose an opponent. They reveal their hand. Choose a card
 * revealed this way and banish it. When they hold, return it to their hand
 * (even if I'm no longer on the board)."
 */
export const ASHE_FOCUSED: CardScript = {
  name: "Ashe - Focused",
  abilities: [
    {
      id: "onPlayRevealBanish",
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
          { kind: "banish", target: { bound: "chosen" }, bind: "banished" },
          {
            kind: "createDelayed",
            delayed: {
              window: { duration: "permanent", once: true },
              ability: {
                id: "holdReturn",
                kind: "triggered",
                trigger: { event: "scored", method: "hold", player: "opponent" },
                effect: { kind: "returnToHand", target: { bound: "banished" } },
              },
            },
          },
        ],
      },
    },
  ],
};
