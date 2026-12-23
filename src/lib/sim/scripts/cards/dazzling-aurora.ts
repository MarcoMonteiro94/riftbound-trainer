import type { CardScript } from "../schema";

/**
 * "At the end of your turn, reveal cards from the top of your Main Deck until
 * you reveal a unit and banish it. Play it, ignoring its cost, and recycle the
 * rest." (errata, #1405)
 */
export const DAZZLING_AURORA: CardScript = {
  name: "Dazzling Aurora",
  abilities: [
    {
      id: "endOfTurnRevealPlayUnit",
      kind: "triggered",
      trigger: { event: "stepStarted", step: "ending", player: "you" },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "revealUntil",
            filter: { type: "unit" },
            rest: "recycle",
            bind: "found",
          },
          { kind: "banish", target: { bound: "found" }, bind: "banished" },
          {
            kind: "playCardFrom",
            from: "banishment",
            filter: { type: "unit", in: { bound: "banished" } },
            cost: { ignore: { all: true } },
          },
        ],
      },
    },
  ],
};
