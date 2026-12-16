import type { CardScript } from "../schema";

/** "[Reaction]. Counter a spell." */
export const WIND_WALL: CardScript = {
  name: "Wind Wall",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "spell" }, count: { exact: 1 }, bind: "spell" },
      { kind: "counter", target: { bound: "spell" } },
    ],
  },
};
