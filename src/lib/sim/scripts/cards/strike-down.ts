import type { CardScript } from "../schema";

/**
 * "Choose an equipped friendly unit. It deals damage equal to its Might to an
 * enemy unit. Then detach an Equipment from it."
 */
export const STRIKE_DOWN: CardScript = {
  name: "Strike Down",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly", equipped: true },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "enemy",
      },
      { kind: "deal", target: { bound: "enemy" }, amount: { mightOf: { bound: "unit" } } },
      {
        kind: "choose",
        when: "resolution",
        filter: { type: "gear", tags: ["Equipment"], attachedTo: { bound: "unit" } },
        count: { exact: 1 },
        bind: "equipment",
      },
      { kind: "detach", card: { bound: "equipment" } },
    ],
  },
};
