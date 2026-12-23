import type { CardScript } from "../schema";

/**
 * "Look at the top 5 cards of your Main Deck. You may banish a unit from among
 * them, then play it, reducing its cost by [5]. Recycle the remaining cards."
 */
export const REINFORCE: CardScript = {
  name: "Reinforce",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "look", amount: 5, bind: "looked" },
      {
        kind: "chooseFromLooked",
        from: { bound: "looked" },
        filter: { type: "unit" },
        count: { upTo: 1 },
        bind: "chosen",
        action: "play",
      },
      { kind: "banish", target: { bound: "chosen" }, bind: "banished" },
      {
        kind: "playCardFrom",
        from: "banishment",
        filter: { type: "unit", in: { bound: "banished" } },
        cost: { discount: { component: "energy", amount: 5 } },
      },
      { kind: "recycle", target: { bound: "looked" } },
    ],
  },
};
