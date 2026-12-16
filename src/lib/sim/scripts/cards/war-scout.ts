import type { CardScript } from "../schema";

/**
 * "[Accelerate]. When you play me, give a unit +2 :rb_might: this turn."
 */
export const WAR_SCOUT: CardScript = {
  name: "War Scout",
  abilities: [
    {
      id: "onPlayGiveMight",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          {
            kind: "giveMight",
            target: { bound: "unit" },
            amount: 2,
            duration: "thisTurn",
          },
        ],
      },
    },
  ],
  keywords: [{ id: "accelerate" }],
};
