import type { CardScript } from "../schema";

/**
 * "When you play this, give a friendly unit +3 :rb_might: this turn.
 * Exhaust a friendly [Mighty] unit, :rb_exhaust:: Draw 1."
 */
export const INVIGORATING_BLOOM: CardScript = {
  name: "Invigorating Bloom",
  abilities: [
    {
      id: "onPlayGiveFriendlyMight",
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
        ],
      },
    },
    {
      id: "exhaustMightyDraw",
      kind: "activated",
      cost: {
        exhaustSelf: true,
        exhaust: { filter: { type: "unit", controller: "friendly", mighty: true } },
      },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
