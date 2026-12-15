import type { CardScript } from "../schema";

/**
 * "When you play me, you may spend a buff to buff me and ready me.
 * (If I don't have a buff, I get a +1 :rb_might: buff.)"
 */
export const WILDCLAW_SHAMAN: CardScript = {
  name: "Wildclaw Shaman",
  abilities: [
    {
      id: "onPlaySpendBuffBuffAndReady",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      optional: true,
      cost: { spendBuff: { filter: { type: "unit", controller: "friendly" } } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "buff", target: "self" },
          { kind: "ready", target: "self" },
        ],
      },
    },
  ],
};
