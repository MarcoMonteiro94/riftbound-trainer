import type { CardScript } from "../schema";

/**
 * "[Reaction]. Counter a spell if an opponent has played another spell this
 * turn." "Another spell" excludes the spell being countered: an opponent must
 * have played a second spell this turn (or one at all when the target is yours).
 */
export const CRUMBLING_SANDS: CardScript = {
  name: "Crumbling Sands",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "spell" }, count: { exact: 1 }, bind: "spell" },
      {
        kind: "if",
        condition: {
          kind: "any",
          conditions: [
            {
              kind: "all",
              conditions: [
                {
                  kind: "count",
                  filter: { in: { bound: "spell" }, controller: "enemy" },
                  compare: { op: "eq", value: 1 },
                },
                {
                  kind: "playedThisTurn",
                  whose: "opponent",
                  type: "spell",
                  compare: { op: "gte", value: 2 },
                },
              ],
            },
            {
              kind: "all",
              conditions: [
                {
                  kind: "count",
                  filter: { in: { bound: "spell" }, controller: "friendly" },
                  compare: { op: "eq", value: 1 },
                },
                {
                  kind: "playedThisTurn",
                  whose: "opponent",
                  type: "spell",
                  compare: { op: "gte", value: 1 },
                },
              ],
            },
          ],
        },
        then: { kind: "counter", target: { bound: "spell" } },
      },
    ],
  },
};
