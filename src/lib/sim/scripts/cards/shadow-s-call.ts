import type { CardScript } from "../schema";

/**
 * "Choose a friendly unit without [Temporary]. Give it [Temporary]. Draw 2."
 */
export const SHADOW_S_CALL: CardScript = {
  name: "Shadow's Call",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: {
          type: "unit",
          controller: "friendly",
          not: { keyword: "temporary" },
        },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "grantKeyword", target: { bound: "unit" }, keyword: "temporary" },
      { kind: "draw", amount: 2 },
    ],
  },
};
