import type { CardScript } from "../schema";

/** "Move a friendly unit, then move an enemy unit." */
export const VOID_ASSAULT: CardScript = {
  name: "Void Assault",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "friendly",
      },
      { kind: "move", units: { bound: "friendly" }, to: "chosen" },
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "enemy",
      },
      { kind: "move", units: { bound: "enemy" }, to: "chosen" },
    ],
  },
};
