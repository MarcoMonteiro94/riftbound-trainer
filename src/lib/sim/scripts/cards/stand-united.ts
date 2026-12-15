import type { CardScript } from "../schema";

/**
 * "[Hidden]. [Action]. Buff a friendly unit. Buffs give an additional +1 Might
 * to friendly units this turn."
 */
export const STAND_UNITED: CardScript = {
  name: "Stand United",
  abilities: [],
  keywords: [{ id: "hidden" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "buff", target: { bound: "unit" } },
      { kind: "buffBonus", amount: 1, duration: "thisTurn" },
    ],
  },
};
