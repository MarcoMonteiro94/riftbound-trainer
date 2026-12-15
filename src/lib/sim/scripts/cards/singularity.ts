import type { CardScript } from "../schema";

/** "Deal 6 to each of up to two units." */
export const SINGULARITY: CardScript = {
  name: "Singularity",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { upTo: 2 }, bind: "targets" },
      { kind: "deal", target: { bound: "targets" }, amount: 6 },
    ],
  },
};
