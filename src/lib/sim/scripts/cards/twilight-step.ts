import type { CardScript } from "../schema";

/** "Move a unit with 3 Might or less. [Flow] [4][chaos]." */
export const TWILIGHT_STEP: CardScript = {
  name: "Twilight Step",
  abilities: [],
  keywords: [{ id: "flow", value: { energy: 4, power: ["chaos"] } }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", might: { op: "lte", value: 3 } },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "move", units: { bound: "unit" }, to: "chosen" },
    ],
  },
};
