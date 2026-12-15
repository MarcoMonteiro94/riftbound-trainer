import type { CardScript } from "../schema";

/**
 * "[Action]. [Repeat] [1]. Give a unit [Assault 2] this turn." The catalog
 * prints the pre-errata text without "this turn" (official Spiritforged
 * errata, Jan 2026).
 */
export const BLOOD_RUSH: CardScript = {
  name: "Blood Rush",
  abilities: [],
  keywords: [{ id: "repeat", value: { energy: 1 } }],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      {
        kind: "grantKeyword",
        target: { bound: "unit" },
        keyword: "assault",
        value: 2,
        duration: "thisTurn",
      },
    ],
  },
};
