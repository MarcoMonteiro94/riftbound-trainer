import type { CardScript } from "../schema";

/** "Kill a unit." */
export const VENGEANCE: CardScript = {
  name: "Vengeance",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "kill", target: { bound: "target" } },
    ],
  },
};
