import type { CardScript } from "../schema";

/**
 * "[Action]. This costs :rb_energy_2: less if you control something that's
 * [Empowered]. Deal 4 to a unit at a battlefield." ([Action] comes from the
 * printed card.)
 */
export const SHOCK_BLAST: CardScript = {
  name: "Shock Blast",
  abilities: [
    {
      id: "costsLessWithEmpoweredObject",
      kind: "passive",
      condition: {
        kind: "count",
        filter: { empowered: true, controller: "friendly" },
        compare: { op: "gte", value: 1 },
      },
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
        bind: "target",
      },
      { kind: "deal", target: { bound: "target" }, amount: 4 },
    ],
  },
};
