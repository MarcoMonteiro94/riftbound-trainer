import type { CardScript } from "../schema";

/**
 * "Choose a friendly unit and a battlefield. Move all enemy units at that
 * battlefield with less Might than the chosen unit to their base. Gain 1 XP."
 */
export const STARE_DOWN: CardScript = {
  name: "Stare Down",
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
      {
        kind: "choose",
        filter: { type: "battlefield" },
        count: { exact: 1 },
        bind: "field",
      },
      {
        kind: "move",
        units: {
          type: "unit",
          controller: "enemy",
          at: { bound: "field" },
          mightVsBound: { op: "lt", bound: { bound: "unit" } },
        },
        to: { baseOf: { type: "unit", controller: "enemy", at: { bound: "field" } } },
      },
      { kind: "gainXp", amount: 1 },
    ],
  },
};
