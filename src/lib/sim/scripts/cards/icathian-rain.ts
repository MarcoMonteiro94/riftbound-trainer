import type { CardScript } from "../schema";

/**
 * "Do this 6 times: Deal 2 to a unit. (You can choose different units)."
 * 388.1.a: "Do this" followed by "6 times" creates six Reflexive Triggers on
 * the chain, each a separate item with its own target and resolution window
 * (389.2, 429.5.d).
 */
export const ICATHIAN_RAIN: CardScript = {
  name: "Icathian Rain",
  abilities: [],
  effect: {
    kind: "doThis",
    times: 6,
    step: {
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
        { kind: "deal", target: { bound: "target" }, amount: 2 },
      ],
    },
  },
};
