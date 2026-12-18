import type { CardScript } from "../schema";

/**
 * "[Hidden]. Banish a unit, then its owner plays it to the same location,
 * ignoring its cost."
 */
export const TEMPORAL_BREACH: CardScript = {
  name: "Temporal Breach",
  abilities: [],
  keywords: [{ id: "hidden" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit" },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "banish",
        target: { bound: "unit" },
        bind: "banished",
        bindLocation: "unitLocation",
      },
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
          location: { boundLocation: "unitLocation", force: true },
        },
      },
    ],
  },
};
