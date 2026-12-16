import type { CardScript } from "../schema";

/**
 * "[Action]. Move a friendly unit, then play a Bomb gear token to a
 * battlefield."
 */
export const SATCHEL_CHARGE: CardScript = {
  name: "Satchel Charge",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "move", units: { bound: "unit" }, to: "chosen" },
      {
        kind: "choose",
        when: "resolution",
        filter: { type: "battlefield" },
        count: { exact: 1 },
        bind: "field",
      },
      {
        kind: "playToken",
        token: "Bomb",
        count: 1,
        location: { bound: "field" },
      },
    ],
  },
};
