import type { CardScript } from "../schema";

/**
 * "[Reaction]. Gain control of a spell. You may make new choices for it."
 */
export const MYSTIC_REVERSAL: CardScript = {
  name: "Mystic Reversal",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "spell" }, count: { exact: 1 }, bind: "spell" },
      { kind: "gainControl", target: { bound: "spell" } },
      { kind: "may", step: { kind: "newChoices", target: { bound: "spell" } } },
    ],
  },
};
