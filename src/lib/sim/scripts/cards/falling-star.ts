import type { CardScript } from "../schema";

/**
 * "Deal 3 to a unit.
 * Deal 3 to a unit." (errata oficial)
 * 355.6: every target of a spell is chosen while playing it, one per line.
 * Each line is its own instruction: a target that left before resolution
 * skips only its own Deal (359.3.e).
 */
export const FALLING_STAR: CardScript = {
  name: "Falling Star",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "first" },
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "second" },
      { kind: "deal", target: { bound: "first" }, amount: 3 },
      { kind: "deal", target: { bound: "second" }, amount: 3 },
    ],
  },
};
