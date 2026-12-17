import type { CardScript } from "../schema";

/**
 * "[Repeat] [2][fury]. Deal 2 to a unit at a battlefield, then deal 2 to up
 * to one other unit." The second target is chosen while resolving, after the
 * first deal, and never names the first unit.
 */
export const PIERCING_LIGHT: CardScript = {
  name: "Piercing Light",
  abilities: [],
  keywords: [{ id: "repeat", value: { energy: 2, power: ["fury"] } }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield" },
        count: { exact: 1 },
        bind: "first",
      },
      { kind: "deal", target: { bound: "first" }, amount: 2 },
      {
        kind: "choose",
        when: "resolution",
        filter: { type: "unit", not: { in: { bound: "first" } } },
        count: { upTo: 1 },
        bind: "second",
      },
      { kind: "deal", target: { bound: "second" }, amount: 2 },
    ],
  },
};
