import type { CardScript } from "../schema";

/**
 * "[Deploy]. When you play this, discard 1, then draw 3. When you hold here,
 * return this to its owner's hand."
 */
export const THE_GOOD_STUFF: CardScript = {
  name: "The Good Stuff",
  abilities: [
    {
      id: "onPlayDiscardDraw",
      kind: "triggered",
      printedLine: 1,
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "discard", amount: 1 },
          { kind: "draw", amount: 3 },
        ],
      },
    },
    {
      id: "onHoldReturnSelf",
      kind: "triggered",
      printedLine: 2,
      trigger: { event: "scored", method: "hold", player: "you", here: true },
      effect: { kind: "returnToHand", target: "self" },
    },
  ],
  keywords: [{ id: "deploy" }],
};
