import type { CardScript } from "../schema";

/**
 * "[Action]. Deal 5 damage split among units at a single battlefield."
 */
export const SCORCHED_EARTH: CardScript = {
  name: "Scorched Earth",
  abilities: [],
  keywords: [{ id: "action" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "battlefield" },
        count: { exact: 1 },
        bind: "field",
      },
      {
        kind: "split",
        filter: { type: "unit", at: { bound: "field" } },
        total: 5,
        bind: "targets",
      },
      { kind: "deal", split: { bound: "targets" } },
    ],
  },
};
