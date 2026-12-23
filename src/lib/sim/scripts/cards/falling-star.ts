import type { CardScript } from "../schema";

/**
 * "Do this 2 times: Deal 3 to a unit. (You can choose different units)."
 * 388.1.a: "Do this" followed by "2 times" creates two Reflexive Triggers on
 * the chain, each a separate item with its own target and its own resolution
 * window and Cleanup (389.2, 429.5.d). An item whose target died before it
 * resolves deals no damage (359.3.e).
 */
export const FALLING_STAR: CardScript = {
  name: "Falling Star",
  abilities: [],
  effect: {
    kind: "doThis",
    times: 2,
    step: {
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
        { kind: "deal", target: { bound: "target" }, amount: 3 },
      ],
    },
  },
};
