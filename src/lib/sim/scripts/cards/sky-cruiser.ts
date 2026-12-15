import type { CardScript } from "../schema";

/**
 * "Discard a gear, :rb_energy_1:, :rb_exhaust:: Deal 4 to a unit at a
 * battlefield."
 */
export const SKY_CRUISER: CardScript = {
  name: "Sky Cruiser",
  abilities: [
    {
      id: "discardGearDealFour",
      kind: "activated",
      cost: {
        discard: { count: 1, filter: { type: "gear" } },
        energy: 1,
        exhaustSelf: true,
      },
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
        ],
      },
    },
  ],
};
