import type { CardScript } from "../schema";

/**
 * "[Action]. Each opponent reveals the top card of their Main Deck. Choose one
 * and banish it, then play it, ignoring its cost. Then recycle the rest."
 *
 * O motor modela dois assentos: "each opponent" é o oponente único e "choose
 * one" recai sobre a única carta revelada.
 */
export const BLIND_FURY: CardScript = {
  name: "Blind Fury",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "reveal", who: "opponent", amount: 1, bind: "revealed" },
      { kind: "banish", target: { bound: "revealed" }, bind: "banished" },
      {
        kind: "playCardFrom",
        from: "banishment",
        who: "opponent",
        filter: { in: { bound: "banished" } },
        cost: { ignore: { all: true } },
      },
      { kind: "recycle", target: { bound: "revealed" } },
    ],
  },
};
