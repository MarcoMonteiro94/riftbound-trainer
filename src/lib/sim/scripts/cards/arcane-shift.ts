import type { CardScript } from "../schema";

/**
 * "[Action]. Banish a friendly unit, then its owner plays it, ignoring its
 * cost. Deal 3 to an enemy unit at a battlefield. Banish this."
 */
export const ARCANE_SHIFT: CardScript = {
  name: "Arcane Shift",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "if",
        condition: { kind: "bound", bound: "unit" },
        then: {
          kind: "sequence",
          steps: [
            { kind: "banish", target: { bound: "unit" }, bind: "banished" },
            {
              kind: "if",
              condition: { kind: "bound", bound: "banished" },
              then: {
                kind: "playCardFrom",
                from: "banishment",
                who: { ownerOf: { bound: "banished" } },
                actor: { ownerOf: { bound: "banished" } },
                filter: { type: "unit", in: { bound: "banished" } },
                cost: { ignore: { all: true } },
              },
            },
          ],
        },
      },
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy", location: "battlefield" },
        count: { exact: 1 },
        bind: "enemy",
      },
      { kind: "deal", target: { bound: "enemy" }, amount: 3 },
      { kind: "banish", target: "self" },
    ],
  },
};
