import type { CardScript } from "../schema";

/**
 * "I must be assigned combat damage last.
 * :rb_exhaust:: Deal damage equal to my Might to a unit at a battlefield.
 * Use this ability only while I'm at a battlefield."
 */
export const CAITLYN_PATROLLING: CardScript = {
  name: "Caitlyn - Patrolling",
  abilities: [
    {
      id: "damageLast",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "assignedLast" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "snipe",
      kind: "activated",
      cost: { exhaustSelf: true },
      condition: { kind: "source", filter: { location: "battlefield" } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", location: "battlefield" },
            count: { exact: 1 },
            bind: "target",
          },
          { kind: "deal", target: { bound: "target" }, amount: { mightOf: "self" } },
        ],
      },
    },
  ],
};
