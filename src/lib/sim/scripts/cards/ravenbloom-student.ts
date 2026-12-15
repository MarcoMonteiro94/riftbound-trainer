import type { CardScript } from "../schema";

/** "When you play a spell, give me +1 Might this turn." */
export const RAVENBLOOM_STUDENT: CardScript = {
  name: "Ravenbloom Student",
  abilities: [
    {
      id: "onSpellBuff",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { type: "spell", controller: "friendly" },
      },
      effect: { kind: "giveMight", target: "self", amount: 1, duration: "thisTurn" },
    },
  ],
};
