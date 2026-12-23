import type { CardScript } from "../schema";

/**
 * "Deal 2 to a unit." six times (errata oficial).
 * 355.6: every target of a spell is chosen while playing it, one per line.
 * Each line is its own instruction: a target that left before resolution
 * skips only its own Deal (359.3.e).
 */
export const ICATHIAN_RAIN: CardScript = {
  name: "Icathian Rain",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "t1" },
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "t2" },
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "t3" },
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "t4" },
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "t5" },
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "t6" },
      { kind: "deal", target: { bound: "t1" }, amount: 2 },
      { kind: "deal", target: { bound: "t2" }, amount: 2 },
      { kind: "deal", target: { bound: "t3" }, amount: 2 },
      { kind: "deal", target: { bound: "t4" }, amount: 2 },
      { kind: "deal", target: { bound: "t5" }, amount: 2 },
      { kind: "deal", target: { bound: "t6" }, amount: 2 },
    ],
  },
};
