import type { CardScript } from "../schema";

/**
 * "When you conquer here, look at the top two cards of your Main Deck. You may
 * recycle one or both of them. Put those you don't back in any order."
 */
export const THE_CANDLELIT_SANCTUM: CardScript = {
  name: "The Candlelit Sanctum",
  abilities: [
    {
      id: "onConquerLookRecycle",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "look", amount: 2, bind: "looked" },
          {
            kind: "chooseFromLooked",
            from: { bound: "looked" },
            count: "anyNumber",
            bind: "recycled",
          },
          { kind: "recycle", target: { bound: "recycled" } },
          { kind: "moveLooked", target: { bound: "looked" }, to: "top" },
        ],
      },
    },
  ],
};
