import type { CardScript } from "../schema";

/**
 * "[Vision] (When you play this, look at the top card of your Main Deck. You
 * may recycle it.) / [Action][>] Kill this, :rb_exhaust:: Give a unit
 * +2 :rb_might: this turn." Vision is the engine's Play Effect (817.1.b).
 */
export const DIVINING_SHELLS: CardScript = {
  name: "Divining Shells",
  abilities: [
    {
      id: "killSelfGiveMight",
      kind: "activated",
      keywords: [{ id: "action" }],
      cost: { killSelf: true, exhaustSelf: true },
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
  keywords: [{ id: "vision" }],
};
