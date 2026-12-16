import type { CardScript } from "../schema";

/**
 * "[Reaction]. Counter a spell with Power cost :rb_rune_rainbow: :rb_rune_rainbow:
 * or more."
 */
export const HUSH: CardScript = {
  name: "Hush",
  abilities: [],
  keywords: [{ id: "reaction" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "spell", powerCost: { op: "gte", value: 2 } },
        count: { exact: 1 },
        bind: "spell",
      },
      { kind: "counter", target: { bound: "spell" } },
    ],
  },
};
