import type { CardScript } from "../schema";

/**
 * "Do this 6 times: Deal 2 to a unit. (You can choose different units)."
 * The first target is chosen when the spell is played; each later target is
 * chosen while resolving, after the previous deal.
 */
export const ICATHIAN_RAIN: CardScript = {
  name: "Icathian Rain",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "t1" },
      { kind: "deal", target: { bound: "t1" }, amount: 2 },
      {
        kind: "choose",
        when: "resolution",
        filter: { type: "unit" },
        count: { exact: 1 },
        bind: "t2",
      },
      { kind: "deal", target: { bound: "t2" }, amount: 2 },
      {
        kind: "choose",
        when: "resolution",
        filter: { type: "unit" },
        count: { exact: 1 },
        bind: "t3",
      },
      { kind: "deal", target: { bound: "t3" }, amount: 2 },
      {
        kind: "choose",
        when: "resolution",
        filter: { type: "unit" },
        count: { exact: 1 },
        bind: "t4",
      },
      { kind: "deal", target: { bound: "t4" }, amount: 2 },
      {
        kind: "choose",
        when: "resolution",
        filter: { type: "unit" },
        count: { exact: 1 },
        bind: "t5",
      },
      { kind: "deal", target: { bound: "t5" }, amount: 2 },
      {
        kind: "choose",
        when: "resolution",
        filter: { type: "unit" },
        count: { exact: 1 },
        bind: "t6",
      },
      { kind: "deal", target: { bound: "t6" }, amount: 2 },
    ],
  },
};
