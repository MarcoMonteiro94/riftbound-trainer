import type { CardScript } from "../schema";

/**
 * "[Action]. Ready a friendly unit. It deals damage equal to its Might to an
 * enemy unit at a battlefield." ([Action] comes from the printed card.)
 */
export const LAST_BREATH: CardScript = {
  name: "Last Breath",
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
      { kind: "ready", target: { bound: "unit" } },
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy", location: "battlefield" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "deal", target: { bound: "target" }, amount: { mightOf: { bound: "unit" } } },
    ],
  },
};
