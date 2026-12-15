import type { CardScript } from "../schema";

/** "[Action]. Deal 6 to a unit at a battlefield." */
export const FALLING_COMET: CardScript = {
  name: "Falling Comet",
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
      { kind: "deal", target: { bound: "target" }, amount: 6 },
    ],
  },
};
