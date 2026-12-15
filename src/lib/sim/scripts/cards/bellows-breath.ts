import type { CardScript } from "../schema";

/**
 * "[Action]. [Repeat] :rb_energy_1::rb_rune_mind:. Deal 1 to up to three units
 * at the same location." The first unit fixes the Location (Base or
 * battlefield); the other two must be there, and none of them is repeated.
 */
export const BELLOWS_BREATH: CardScript = {
  name: "Bellows Breath",
  abilities: [],
  keywords: [{ id: "repeat", value: { energy: 1, power: ["mind"] } }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit" },
        count: { exact: 1 },
        bind: "first",
      },
      {
        kind: "choose",
        filter: {
          type: "unit",
          atLocationOf: { bound: "first" },
          not: { in: { bound: "first" } },
        },
        count: { upTo: 2 },
        bind: "others",
      },
      { kind: "deal", target: { bound: "first" }, amount: 1 },
      { kind: "deal", target: { bound: "others" }, amount: 1 },
    ],
  },
};
