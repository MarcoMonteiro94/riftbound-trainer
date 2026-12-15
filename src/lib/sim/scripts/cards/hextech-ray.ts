import type { CardScript } from "../schema";

/** "[Action]. Deal 3 to a unit at a battlefield." ([Action] comes from the printed card.) */
export const HEXTECH_RAY: CardScript = {
  name: "Hextech Ray",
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
      { kind: "deal", target: { bound: "target" }, amount: 3 },
    ],
  },
};
