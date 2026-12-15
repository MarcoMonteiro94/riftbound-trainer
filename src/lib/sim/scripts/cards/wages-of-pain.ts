import type { CardScript } from "../schema";

/**
 * "[Hidden]. [Action]. Deal 3 to a unit at a battlefield. Play a Gold gear
 * token exhausted." ([Action] comes from the printed card.)
 */
export const WAGES_OF_PAIN: CardScript = {
  name: "Wages of Pain",
  abilities: [],
  keywords: [{ id: "hidden" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "deal", target: { bound: "target" }, amount: 3 },
      { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
    ],
  },
};
