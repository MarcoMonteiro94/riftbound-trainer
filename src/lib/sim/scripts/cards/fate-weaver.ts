import type { CardScript } from "../schema";

/**
 * "When you play me, look at the top 4 cards of your Main Deck. You may reveal
 * a spell with Energy cost [4] or more from among them and draw it. Recycle the
 * rest."
 */
export const FATE_WEAVER: CardScript = {
  name: "Fate Weaver",
  abilities: [
    {
      id: "onPlayLookSpell",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "look", amount: 4, bind: "looked" },
          {
            kind: "chooseFromLooked",
            from: { bound: "looked" },
            filter: { type: "spell", cost: { op: "gte", value: 4 } },
            count: { upTo: 1 },
            bind: "chosen",
          },
          { kind: "moveLooked", target: { bound: "chosen" }, to: "hand", reveal: true },
          { kind: "recycle", target: { bound: "looked" } },
        ],
      },
    },
  ],
};
