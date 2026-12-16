import type { CardScript } from "../schema";

/**
 * "[Show Off] a card. When you play me, if you showed off a card, [Predict]
 * equal to its Power cost, then draw 2."
 */
export const THE_EMPYREAN: CardScript = {
  name: "The Empyrean",
  abilities: [
    {
      id: "onPlayShowedOffPredictDraw",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "if",
        condition: { kind: "bound", bound: "showedOff" },
        then: {
          kind: "sequence",
          steps: [
            { kind: "predict", amount: { costOf: { bound: "showedOff" }, part: "power" } },
            { kind: "draw", amount: 2 },
          ],
        },
      },
    },
  ],
  keywords: [{ id: "showOff", showOff: { filter: {}, count: 1 } }],
};
