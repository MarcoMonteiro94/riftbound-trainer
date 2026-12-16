import type { CardScript } from "../schema";

/**
 * "[Reaction]. Counter a spell. Its controller can't play spells this turn."
 */
export const LILTING_LULLABY: CardScript = {
  name: "Lilting Lullaby",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "spell" }, count: { exact: 1 }, bind: "spell" },
      {
        kind: "restrictPlayer",
        player: { controllerOf: { bound: "spell" } },
        action: "playSpell",
        duration: "thisTurn",
      },
      { kind: "counter", target: { bound: "spell" } },
    ],
  },
};
