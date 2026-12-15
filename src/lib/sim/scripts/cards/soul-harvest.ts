import type { CardScript } from "../schema";

/** "Kill a unit at a battlefield with 3 Might or less." */
export const SOUL_HARVEST: CardScript = {
  name: "Soul Harvest",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: {
          type: "unit",
          location: "battlefield",
          might: { op: "lte", value: 3 },
        },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "kill", target: { bound: "target" } },
    ],
  },
};
