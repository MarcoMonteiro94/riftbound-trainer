import type { CardScript } from "../schema";

/** "When you play me, give a unit +3 :rb_might: this turn." */
export const FIELD_MUSICIANS: CardScript = {
  name: "Field Musicians",
  abilities: [
    {
      id: "onPlayGiveMight",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          { kind: "giveMight", target: { bound: "unit" }, amount: 3, duration: "thisTurn" },
        ],
      },
    },
  ],
};
