import type { CardScript } from "../schema";

/**
 * ":rb_energy_2:, :rb_exhaust:: Move a friendly unit to or from its base."
 * The destination is chosen before the targets: "to" moves a friendly unit at a
 * battlefield to its base; "from" moves a friendly unit at its base to a
 * battlefield of the controller's choice.
 */
export const YASUO_UNFORGIVEN: CardScript = {
  name: "Yasuo - Unforgiven",
  abilities: [
    {
      id: "moveToOrFromBase",
      kind: "activated",
      cost: { energy: 2, exhaustSelf: true },
      effect: {
        kind: "chooseMode",
        count: 1,
        modes: [
          {
            kind: "sequence",
            steps: [
              {
                kind: "choose",
                filter: { type: "unit", controller: "friendly", location: "battlefield" },
                count: { exact: 1 },
                bind: "unit",
              },
              { kind: "move", units: { bound: "unit" }, to: "base" },
            ],
          },
          {
            kind: "sequence",
            steps: [
              {
                kind: "choose",
                filter: { type: "unit", controller: "friendly", location: "base" },
                count: { exact: 1 },
                bind: "unit",
              },
              {
                kind: "choose",
                filter: { type: "battlefield" },
                count: { exact: 1 },
                bind: "field",
              },
              { kind: "move", units: { bound: "unit" }, to: { bound: "field" } },
            ],
          },
        ],
      },
    },
  ],
};
