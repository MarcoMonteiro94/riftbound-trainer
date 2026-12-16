import type { CardScript } from "../schema";

/**
 * "When you conquer, you may exhaust me to reveal the top 2 cards of your Main
 * Deck. You may play one. Then recycle the rest."
 */
export const REKSAI_VOID_BURROWER: CardScript = {
  name: "Rek'sai - Void Burrower",
  abilities: [
    {
      id: "onConquerExhaustRevealPlay",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you" },
      optional: true,
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "reveal", amount: 2, bind: "revealed" },
          {
            kind: "may",
            step: {
              kind: "playCardFrom",
              from: "mainDeck",
              filter: { in: { bound: "revealed" } },
              location: "chosen",
              bind: "played",
            },
          },
          { kind: "recycle", target: { bound: "revealed" } },
        ],
      },
    },
  ],
};
