import type { CardScript } from "../schema";

/**
 * "[Action]. [Repeat] :rb_rune_chaos:. Look at the top 2 cards of your Main
 * Deck. Draw one and recycle the other."
 */
export const CALLED_SHOT: CardScript = {
  name: "Called Shot",
  abilities: [],
  keywords: [{ id: "repeat", value: { power: ["chaos"] } }],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "look", amount: 2, bind: "looked" },
      {
        kind: "chooseFromLooked",
        from: { bound: "looked" },
        count: { exact: 1 },
        bind: "chosen",
      },
      { kind: "moveLooked", target: { bound: "chosen" }, to: "hand" },
      { kind: "recycle", target: { bound: "looked" } },
    ],
  },
};
