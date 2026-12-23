import type { CardScript } from "../schema";

/**
 * "When you play me, look at the top 4 cards of your Main Deck. You may reveal
 * from among them a unit or gear with Energy cost no more than [3] and with
 * Power cost no more than [rainbow] and draw it. Recycle the rest."
 */
export const TRIFARIAN_CAPTAIN: CardScript = {
  name: "Trifarian Captain",
  abilities: [
    {
      id: "onPlayLookDrawSmall",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "look", amount: 4, bind: "looked" },
          {
            kind: "chooseFromLooked",
            from: { bound: "looked" },
            filter: {
              type: ["unit", "gear"],
              cost: { op: "lte", value: 3 },
              powerCost: { op: "lte", value: 1 },
            },
            count: { upTo: 1 },
            bind: "chosen",
            action: "draw",
          },
          { kind: "moveLooked", target: { bound: "chosen" }, to: "hand", reveal: true },
          { kind: "recycle", target: { bound: "looked" } },
        ],
      },
    },
  ],
};
