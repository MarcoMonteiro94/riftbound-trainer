import type { CardScript } from "../schema";

/** "When you hold here, if your Rune Deck is empty, you score 1 point." */
export const COSMIC_VISTA: CardScript = {
  name: "Cosmic Vista",
  abilities: [
    {
      id: "onHoldScoreIfRuneDeckEmpty",
      kind: "triggered",
      trigger: {
        event: "scored",
        method: "hold",
        player: "you",
        here: true,
        condition: { kind: "runeDeckEmpty", whose: "you" },
      },
      effect: { kind: "gainPoint", amount: 1 },
    },
  ],
};
