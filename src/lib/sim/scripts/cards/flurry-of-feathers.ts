import type { CardScript } from "../schema";

/**
 * "[Reaction]. Choose one — Counter a spell. Or play four 1 Might Bird unit
 * tokens with [Deflect]."
 */
export const FLURRY_OF_FEATHERS: CardScript = {
  name: "Flurry of Feathers",
  abilities: [],
  effect: {
    kind: "chooseMode",
    count: 1,
    modes: [
      {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "spell" }, count: { exact: 1 }, bind: "spell" },
          { kind: "counter", target: { bound: "spell" } },
        ],
      },
      {
        kind: "playToken",
        token: "Bird",
        count: 4,
        location: "chosen",
        keywords: [{ id: "deflect" }],
      },
    ],
  },
};
