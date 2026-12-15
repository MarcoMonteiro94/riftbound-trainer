import type { CardScript } from "../schema";

/**
 * "[Action]. Choose an enemy unit at a battlefield. Take control of it and recall it." Control
 * changes first, so the recall sends it to the caster's Base.
 */
export const POSSESSION: CardScript = {
  name: "Possession",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy", location: "battlefield" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "gainControl", target: { bound: "target" } },
      { kind: "recall", target: { bound: "target" } },
    ],
  },
};
