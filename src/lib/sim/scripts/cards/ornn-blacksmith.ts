import type { CardScript } from "../schema";

const lookGear = {
  kind: "sequence" as const,
  steps: [
    { kind: "look" as const, amount: 4, bind: "looked" },
    {
      kind: "chooseFromLooked" as const,
      from: { bound: "looked" },
      filter: { type: "gear" as const },
      count: { upTo: 1 },
      bind: "chosen",
    },
    {
      kind: "moveLooked" as const,
      target: { bound: "chosen" },
      to: "hand" as const,
      reveal: true as const,
    },
    { kind: "recycle" as const, target: { bound: "looked" } },
  ],
};

/**
 * "When you play me or when I hold, look at the top 4 cards of your Main Deck.
 * You may reveal a gear from among them and draw it. Then recycle the rest."
 */
export const ORNN_BLACKSMITH: CardScript = {
  name: "Ornn - Blacksmith",
  abilities: [
    {
      id: "onPlayLookGear",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: lookGear,
    },
    {
      id: "onHoldLookGear",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: lookGear,
    },
  ],
};
