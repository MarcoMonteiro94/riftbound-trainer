import type { CardScript } from "../schema";

/**
 * "[Reaction]. Give a unit +1 Might this turn.
 * [Level 6][>] Give it +3 Might this turn instead."
 */
export const COMBAT_EXPERIENCE: CardScript = {
  name: "Combat Experience",
  abilities: [],
  keywords: [{ id: "reaction" }],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
      {
        kind: "if",
        condition: { kind: "xp", whose: "you", compare: { op: "gte", value: 6 } },
        then: {
          kind: "giveMight",
          target: { bound: "target" },
          amount: 3,
          duration: "thisTurn",
        },
        else: {
          kind: "giveMight",
          target: { bound: "target" },
          amount: 1,
          duration: "thisTurn",
        },
      },
    ],
  },
};
