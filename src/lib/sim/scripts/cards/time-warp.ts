import type { CardScript } from "../schema";

/** "Take a turn after this one. Banish this." */
export const TIME_WARP: CardScript = {
  name: "Time Warp",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [{ kind: "takeExtraTurn" }, { kind: "banish", target: "self" }],
  },
};
