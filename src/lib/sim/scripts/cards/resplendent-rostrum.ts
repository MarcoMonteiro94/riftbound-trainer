import type { CardScript } from "../schema";

/**
 * ":rb_exhaust:: Draw 1 and channel 1 rune exhausted.
 * When this becomes exhausted, give a friendly unit +3 :rb_might: this turn."
 */
export const RESPLENDENT_ROSTRUM: CardScript = {
  name: "Resplendent Rostrum",
  abilities: [
    {
      id: "exhaustDrawChannel",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "draw", amount: 1 },
          { kind: "channel", amount: 1, exhausted: true },
        ],
      },
    },
    {
      id: "onExhaustedGiveFriendlyMight",
      kind: "triggered",
      trigger: { event: "exhausted", filter: { self: true } },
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
        ],
      },
    },
  ],
};
