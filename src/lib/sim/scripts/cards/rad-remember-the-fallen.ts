import type { CardScript } from "../schema";

/**
 * "Play up to 3 units and/or gear from your trash, each with Energy cost no
 * more than [3] and Power cost no more than [rainbow], ignoring their costs."
 */
export const REMEMBER_THE_FALLEN: CardScript = {
  name: "Remember the Fallen",
  abilities: [],
  effect: {
    kind: "repeat",
    times: 3,
    step: {
      kind: "may",
      step: {
        kind: "playCardFrom",
        from: "trash",
        filter: {
          type: ["unit", "gear"],
          cost: { op: "lte", value: 3 },
          powerCost: { op: "lte", value: 1 },
        },
        cost: { ignore: { all: true } },
      },
    },
  },
};
