import type { CardScript } from "../schema";

/**
 * "When you play me or when I conquer, buff me.
 * Spend my buff: Give me +4 :rb_might: this turn."
 */
export const SETT_BRAWLER: CardScript = {
  name: "Sett - Brawler",
  abilities: [
    {
      id: "onPlayBuff",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "buff", target: "self" },
    },
    {
      id: "onConquerBuff",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: { kind: "buff", target: "self" },
    },
    {
      id: "spendBuffForMight",
      kind: "activated",
      cost: { spendBuff: { filter: { type: "unit", controller: "friendly", self: true } } },
      effect: { kind: "giveMight", target: "self", amount: 4, duration: "thisTurn" },
    },
  ],
};
