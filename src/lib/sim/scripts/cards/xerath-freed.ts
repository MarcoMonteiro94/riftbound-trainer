import type { CardScript } from "../schema";

/**
 * ":rb_rune_fury:, :rb_exhaust:: Deal 3 to a unit. Use this ability only while
 * I'm at a battlefield."
 */
export const XERATH_FREED: CardScript = {
  name: "Xerath - Freed",
  abilities: [
    {
      id: "dealThreeAtBattlefield",
      kind: "activated",
      condition: { kind: "source", filter: { type: "unit", location: "battlefield" } },
      cost: { power: ["fury"], exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "deal", target: { bound: "unit" }, amount: 3 },
        ],
      },
    },
  ],
};
