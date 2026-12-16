import type { CardScript } from "../schema";

/**
 * "[Hidden]. When you play me, give a friendly unit +3 :rb_might: this turn,
 * then recycle me if I was played from face down."
 */
export const ELNUK_HERD: CardScript = {
  name: "Elnuk Herd",
  abilities: [
    {
      id: "onPlayBuffThenRecycleIfHidden",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "giveMight", target: { bound: "unit" }, amount: 3, duration: "thisTurn" },
          {
            kind: "if",
            condition: { kind: "playOrigin", origin: "facedown" },
            then: { kind: "recycle", target: "self" },
          },
        ],
      },
    },
  ],
  keywords: [{ id: "hidden" }],
};
