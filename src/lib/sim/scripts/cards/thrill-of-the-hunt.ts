import type { CardScript } from "../schema";

/**
 * "[Reaction]. Banish a friendly unit, then its owner plays it to any
 * battlefield, ignoring its cost."
 */
export const THRILL_OF_THE_HUNT: CardScript = {
  name: "Thrill of the Hunt",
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
                kind: "sequence",
                steps: [
                  {
                    kind: "choose",
                    when: "resolution",
                    chooser: { ownerOf: { bound: "banished" } },
                    filter: { type: "battlefield" },
                    count: { exact: 1 },
                    bind: "battlefield",
                  },
                  {
                    kind: "playCardFrom",
                    from: "banishment",
                    who: { ownerOf: { bound: "banished" } },
                    actor: { ownerOf: { bound: "banished" } },
                    filter: { type: "unit", in: { bound: "banished" } },
                    cost: { ignore: { all: true } },
                    location: {
                      kind: "battlefield",
                      at: { bound: "battlefield" },
                      force: true,
                    },
                  },
                ],
              },
            },
          ],
        },
      },
    ],
  },
};
