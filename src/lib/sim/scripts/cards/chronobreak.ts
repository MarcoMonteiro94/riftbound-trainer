import type { CardScript } from "../schema";

/**
 * "As an additional cost to play this, pay any amount of Power. Banish that
 * many units you control, then for each, its owner plays that unit back to
 * the same location or to their base, ignoring its cost. (You choose the order.)"
 */
export const CHRONOBREAK: CardScript = {
  name: "Chronobreak",
  abilities: [],
  additionalCosts: [{ id: "power", cost: { payAny: { of: "power", bind: "paid" } } }],
  effect: {
    kind: "repeat",
    times: { bound: "paid" },
    step: {
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", controller: "friendly" },
          count: { exact: 1 },
          bind: "unit",
        },
        { kind: "banish", target: { bound: "unit" }, bind: "banished", bindLocation: "loc" },
        {
          kind: "if",
          condition: { kind: "bound", bound: "banished" },
          then: {
            kind: "sequence",
            steps: [
              {
                kind: "chooseOption",
                options: ["Same location", "Base"],
                chooser: { ownerOf: { bound: "banished" } },
                bind: "dest",
              },
              {
                kind: "if",
                condition: { kind: "boundIs", bound: "dest", value: "Base" },
                then: {
                  kind: "playCardFrom",
                  from: "banishment",
                  who: { ownerOf: { bound: "banished" } },
                  actor: { ownerOf: { bound: "banished" } },
                  filter: { type: "unit", in: { bound: "banished" } },
                  cost: { ignore: { all: true } },
                  location: "base",
                },
                else: {
                  kind: "playCardFrom",
                  from: "banishment",
                  who: { ownerOf: { bound: "banished" } },
                  actor: { ownerOf: { bound: "banished" } },
                  filter: { type: "unit", in: { bound: "banished" } },
                  cost: { ignore: { all: true } },
                  location: { boundLocation: "loc", force: true },
                },
              },
            ],
          },
        },
      ],
    },
  },
};
