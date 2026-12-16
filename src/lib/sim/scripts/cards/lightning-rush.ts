import type { CardScript } from "../schema";

/**
 * "[Action]. Look at the top 3 cards of your Main Deck. You may choose a card
 * from among them and draw it. Put the rest into your trash.
 * [Flow] :rb_energy_2::rb_rune_rainbow: (You may play this from your trash for
 * its Flow cost. Then banish it.)"
 */
export const LIGHTNING_RUSH: CardScript = {
  name: "Lightning Rush",
  abilities: [],
  keywords: [{ id: "flow", value: { energy: 2, power: ["A"] } }],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "look", amount: 3, bind: "looked" },
      {
        kind: "chooseFromLooked",
        from: { bound: "looked" },
        count: { upTo: 1 },
        bind: "chosen",
      },
      { kind: "moveLooked", target: { bound: "chosen" }, to: "hand" },
      { kind: "moveLooked", target: { bound: "looked" }, to: "trash" },
    ],
  },
};
