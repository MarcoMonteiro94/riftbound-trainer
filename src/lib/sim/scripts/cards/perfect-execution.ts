import type { CardScript } from "../schema";

/**
 * "Ready a unit and give it [Assault 3] this turn. [Flow] :rb_energy_3::rb_rune_fury:"
 */
export const PERFECT_EXECUTION: CardScript = {
  name: "Perfect Execution",
  abilities: [],
  keywords: [{ id: "flow", value: { energy: 3, power: ["fury"] } }],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "ready", target: { bound: "unit" } },
      {
        kind: "grantKeyword",
        target: { bound: "unit" },
        keyword: "assault",
        value: 3,
        duration: "thisTurn",
      },
    ],
  },
};
