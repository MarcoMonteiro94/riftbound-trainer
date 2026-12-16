import type { CardScript } from "../schema";

/**
 * "[Repeat] :rb_energy_2:. Look at the top 3 cards of your Main Deck. You may
 * reveal a unit from among them and draw it. Recycle the rest."
 */
export const DOUBLE_TROUBLE: CardScript = {
  name: "Double Trouble",
  abilities: [],
  keywords: [{ id: "repeat", value: { energy: 2 } }],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "look", amount: 3, bind: "looked" },
      {
        kind: "chooseFromLooked",
        from: { bound: "looked" },
        filter: { type: "unit" },
        count: { upTo: 1 },
        bind: "chosen",
      },
      { kind: "moveLooked", target: { bound: "chosen" }, to: "hand", reveal: true },
      { kind: "recycle", target: { bound: "looked" } },
    ],
  },
};
