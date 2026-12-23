import type { CardScript } from "../schema";

/**
 * "Reveal the top 2 cards of your Main Deck. You may banish one, then play it,
 * reducing its cost by [2]. Draw any you didn't banish." (errata, #1405)
 */
export const VOID_RUSH: CardScript = {
  name: "Void Rush",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "reveal", amount: 2, bind: "revealed" },
      {
        kind: "chooseFromLooked",
        from: { bound: "revealed" },
        count: { upTo: 1 },
        bind: "chosen",
        action: "play",
      },
      { kind: "banish", target: { bound: "chosen" }, bind: "banished" },
      {
        kind: "playCardFrom",
        from: "banishment",
        filter: { in: { bound: "banished" } },
        cost: { discount: { component: "energy", amount: 2 } },
      },
      { kind: "moveLooked", target: { bound: "revealed" }, to: "hand" },
    ],
  },
};
