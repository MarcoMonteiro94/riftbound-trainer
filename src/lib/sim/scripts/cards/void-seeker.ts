import type { CardScript } from "../schema";

/** "[Action]. Deal 4 to a unit at a battlefield. Draw 1." */
export const VOID_SEEKER: CardScript = {
  name: "Void Seeker",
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
      { kind: "deal", target: { bound: "target" }, amount: 4 },
      { kind: "draw", amount: 1 },
    ],
  },
};
