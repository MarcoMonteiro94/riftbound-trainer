import type { CardScript } from "../schema";

/**
 * "Each player looks at the top 5 cards of their Main Deck, banishes one of
 * them, then recycles the rest. Starting with the next player, each player
 * plays those cards, ignoring Energy costs. (They must still pay Power costs.)"
 * (errata, #1405). The picks are linked to this spell, so the second pass finds
 * both players' cards among their Banishments.
 */
export const PROMISING_FUTURE: CardScript = {
  name: "Promising Future",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "eachPlayer",
        order: "turnPlayer",
        step: {
          kind: "sequence",
          steps: [
            { kind: "look", amount: 5, bind: "looked" },
            {
              kind: "chooseFromLooked",
              from: { bound: "looked" },
              count: { exact: 1 },
              bind: "chosen",
              action: "play",
            },
            { kind: "banish", target: { bound: "chosen" }, bind: "banished" },
            { kind: "linkObjects", linkId: "promisingFuture", target: { bound: "banished" } },
            { kind: "recycle", target: { bound: "looked" } },
          ],
        },
      },
      { kind: "readLinked", linkId: "promisingFuture", bind: "picks" },
      {
        kind: "eachPlayer",
        order: "opponent",
        step: {
          kind: "playCardFrom",
          from: "banishment",
          filter: { in: { bound: "picks" } },
          cost: { ignore: { energy: true } },
        },
      },
    ],
  },
};
