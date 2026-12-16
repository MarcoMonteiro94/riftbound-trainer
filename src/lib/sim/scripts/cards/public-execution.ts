import type { CardScript } from "../schema";

/**
 * "Choose a friendly unit. Kill an enemy unit with less Might than it.
 * [Flow] :rb_energy_5::rb_rune_rainbow::rb_rune_rainbow:"
 */
export const PUBLIC_EXECUTION: CardScript = {
  name: "Public Execution",
  abilities: [],
  keywords: [{ id: "flow", value: { energy: 5, power: ["A", "A"] } }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "friendly",
      },
      {
        kind: "choose",
        filter: {
          type: "unit",
          controller: "enemy",
          mightVsBound: { op: "lt", bound: { bound: "friendly" } },
        },
        count: { exact: 1 },
        bind: "enemy",
      },
      { kind: "kill", target: { bound: "enemy" } },
    ],
  },
};
