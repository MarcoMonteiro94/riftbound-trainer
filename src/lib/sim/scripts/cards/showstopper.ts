import type { CardScript } from "../schema";

/** "Buff a friendly unit in your base, then move it to a battlefield." */
export const SHOWSTOPPER: CardScript = {
  name: "Showstopper",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly", location: "base" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "choose", filter: { type: "battlefield" }, count: { exact: 1 }, bind: "field" },
      { kind: "buff", target: { bound: "unit" } },
      { kind: "move", units: { bound: "unit" }, to: { bound: "field" } },
    ],
  },
};
