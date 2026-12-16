import type { CardScript } from "../schema";

/**
 * "[Show Off] a unit. If you showed off a unit, deal damage equal to that
 * unit's Might to a unit."
 */
export const PRIMORDIAL_ROAR: CardScript = {
  name: "Primordial Roar",
  abilities: [],
  keywords: [{ id: "showOff", showOff: { filter: { type: "unit" }, count: 1 } }],
  effect: {
    kind: "if",
    condition: { kind: "bound", bound: "showedOff" },
    then: {
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          when: "resolution",
          filter: { type: "unit" },
          count: { exact: 1 },
          bind: "target",
        },
        { kind: "deal", target: { bound: "target" }, amount: { mightOf: { bound: "showedOff" } } },
      ],
    },
  },
};
