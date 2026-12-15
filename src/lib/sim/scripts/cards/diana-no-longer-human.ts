import type { CardScript } from "../schema";

/** "[Ambush]. When you play a spell, give me +2 :rb_might: this turn." */
export const DIANA_NO_LONGER_HUMAN: CardScript = {
  name: "Diana - No Longer Human",
  abilities: [
    {
      id: "onSpellGiveMight",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { type: "spell", controller: "friendly" },
      },
      effect: { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
    },
  ],
  keywords: [{ id: "ambush" }],
};
