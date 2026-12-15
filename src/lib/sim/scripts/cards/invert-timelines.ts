import type { CardScript } from "../schema";

/** "Each player discards their hand, then draws 4." */
export const INVERT_TIMELINES: CardScript = {
  name: "Invert Timelines",
  abilities: [],
  effect: {
    kind: "eachPlayer",
    step: {
      kind: "sequence",
      steps: [
        { kind: "discard", who: "you", allHand: true },
        { kind: "draw", who: "you", amount: 4 },
      ],
    },
  },
};
