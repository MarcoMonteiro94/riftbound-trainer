import type { CardScript } from "../schema";

/**
 * "[Reaction]. [Repeat] :rb_energy_2:. Counter a spell unless its controller
 * pays :rb_energy_2:."
 */
export const HARD_BARGAIN: CardScript = {
  name: "Hard Bargain",
  abilities: [],
  keywords: [{ id: "repeat", value: { energy: 2 } }],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "spell" }, count: { exact: 1 }, bind: "spell" },
      { kind: "counter", target: { bound: "spell" }, unlessPays: { energy: 2 } },
    ],
  },
};
