import type { CardScript } from "../schema";

/**
 * "[Hidden]. [Reaction]. Choose a battlefield you control and a unit you
 * control at a different location. Move that unit to that battlefield and
 * give it +2 Might this turn."
 */
export const RESONATING_STRIKE: CardScript = {
  name: "Resonating Strike",
  abilities: [],
  keywords: [{ id: "hidden" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "battlefield", controller: "friendly" },
        count: { exact: 1 },
        bind: "battlefield",
      },
      {
        kind: "choose",
        filter: {
          type: "unit",
          controller: "friendly",
          not: { at: { bound: "battlefield" } },
        },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "move", units: { bound: "unit" }, to: { bound: "battlefield" } },
      {
        kind: "giveMight",
        target: { bound: "unit" },
        amount: 2,
        duration: "thisTurn",
      },
    ],
  },
};
