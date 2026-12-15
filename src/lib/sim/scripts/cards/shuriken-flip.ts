import type { CardScript } from "../schema";

/** "Deal 2 to up to one enemy unit at a battlefield, then move a friendly unit. [Flow] [3][R]." */
export const SHURIKEN_FLIP: CardScript = {
  name: "Shuriken Flip",
  abilities: [],
  keywords: [{ id: "flow", value: { energy: 3, power: ["A"] } }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy", location: "battlefield" },
        count: { upTo: 1 },
        bind: "enemy",
      },
      { kind: "deal", target: { bound: "enemy" }, amount: 2 },
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "friendly",
      },
      { kind: "move", units: { bound: "friendly" }, to: "chosen" },
    ],
  },
};
