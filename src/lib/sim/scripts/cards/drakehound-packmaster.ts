import type { CardScript } from "../schema";

/**
 * "When you play me, reveal the top card of each opponent's Main Deck. Choose
 * one and banish it, then play it, ignoring its cost. Recycle the rest."
 *
 * No modelo de dois assentos "each opponent" é o oponente único e "choose one"
 * recai sobre a única carta revelada (como Blind Fury, #337).
 */
export const DRAKEHOUND_PACKMASTER: CardScript = {
  name: "Drakehound Packmaster",
  abilities: [
    {
      id: "onPlayRevealBanishPlay",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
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
    },
  ],
};
