import type { CardScript } from "../schema";

/** ":rb_energy_1:, :rb_exhaust:: Move a friendly unit at a battlefield to your base." */
export const THE_SYREN: CardScript = {
  name: "The Syren",
  abilities: [
    {
      id: "moveToBase",
      kind: "activated",
      cost: { energy: 1, exhaustSelf: true },
      effect: {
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
    },
  ],
};
