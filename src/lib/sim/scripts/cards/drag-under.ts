import type { CardScript } from "../schema";

/**
 * "[Action]. I cost :rb_energy_2: less to play from anywhere other than your
 * hand. Kill a unit at a battlefield."
 */
export const DRAG_UNDER: CardScript = {
  name: "Drag Under",
  abilities: [
    {
      id: "costsLessOutsideHand",
      kind: "passive",
      condition: { kind: "playOrigin", origin: "hand", different: true },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyCost", discount: { amount: 2 } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "kill", target: { bound: "unit" } },
    ],
  },
};
