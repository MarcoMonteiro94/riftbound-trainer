import type { CardScript } from "../schema";

/**
 * "[Action]. Deal 2 to a unit at a battlefield. If you control a facedown
 * card, deal 4 to it instead."
 */
export const MONSTER_HARPOON: CardScript = {
  name: "Monster Harpoon",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield" },
        count: { exact: 1 },
        bind: "target",
      },
      {
        kind: "if",
        condition: {
          kind: "count",
          filter: { zone: "facedown", controller: "friendly" },
          compare: { op: "gte", value: 1 },
        },
        then: { kind: "deal", target: { bound: "target" }, amount: 4 },
        else: { kind: "deal", target: { bound: "target" }, amount: 2 },
      },
    ],
  },
};
