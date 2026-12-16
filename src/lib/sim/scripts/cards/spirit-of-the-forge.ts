import type { CardScript } from "../schema";

/**
 * "You may return a friendly gear to its owner's hand as an additional cost to
 * play me. When you play me, if you paid the additional cost, ready me and
 * give me +:rb_might: this turn equal to the Energy cost of the gear you
 * returned."
 */
export const SPIRIT_OF_THE_FORGE: CardScript = {
  name: "Spirit of the Forge",
  abilities: [
    {
      id: "onPlayPaidReadyAndMight",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: { kind: "paidAdditional", id: "gear" },
      },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "ready", target: "self" },
          {
            kind: "giveMight",
            target: "self",
            amount: { costOf: { bound: "gear" }, part: "energy" },
            duration: "thisTurn",
          },
        ],
      },
    },
  ],
  additionalCosts: [
    {
      id: "gear",
      optional: true,
      bind: "gear",
      cost: { returnToHand: { filter: { type: "gear", controller: "friendly" } } },
    },
  ],
};
