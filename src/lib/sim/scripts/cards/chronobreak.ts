import type { CardScript } from "../schema";

/**
 * "As an additional cost to play this, pay any amount of Power. Banish that
 * many units you control, then for each, its owner plays that unit back to
 * the same location or to their base, ignoring its cost. (You choose the
 * order.)"
 *
 * The units are chosen while resolving, after the Power is paid: `banish`
 * with `amount: { bound: "paid" }` asks for that many distinct units (all of
 * them when fewer are controlled), then the repeat asks which remaining
 * banished unit to bring back next and its owner picks the destination.
 */
export const CHRONOBREAK: CardScript = {
  name: "Chronobreak",
  abilities: [],
  additionalCosts: [{ id: "power", cost: { payAny: { of: "power", bind: "paid" } } }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "banish",
        target: { type: "unit", controller: "friendly" },
        amount: { bound: "paid" },
        bind: "banished",
        bindLocations: "unitLocations",
      },
      {
        kind: "repeat",
        times: { bound: "banished" },
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              when: "resolution",
              filter: { type: "unit", zone: "banishment", in: { bound: "banished" } },
              count: { exact: 1 },
              bind: "unit",
            },
            {
              kind: "if",
              condition: { kind: "bound", bound: "unit" },
              then: {
                kind: "sequence",
                steps: [
                  {
                    kind: "chooseOption",
                    options: ["Same location", "Base"],
                    chooser: { ownerOf: { bound: "unit" } },
                    bind: "dest",
                  },
                  {
                    kind: "if",
                    condition: { kind: "boundIs", bound: "dest", value: "Base" },
                    then: {
                      kind: "playCardFrom",
                      from: "banishment",
                      who: { ownerOf: { bound: "unit" } },
                      actor: { ownerOf: { bound: "unit" } },
                      filter: { type: "unit", in: { bound: "unit" } },
                      cost: { ignore: { all: true } },
                      location: "base",
                    },
                    else: {
                      kind: "playCardFrom",
                      from: "banishment",
                      who: { ownerOf: { bound: "unit" } },
                      actor: { ownerOf: { bound: "unit" } },
                      filter: { type: "unit", in: { bound: "unit" } },
                      cost: { ignore: { all: true } },
                      location: { boundCardLocation: "unitLocations", force: true },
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
