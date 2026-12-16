import type { CardScript } from "../schema";

/**
 * "[Disarm]. When you reduce the Might of an enemy unit here by 1 or more,
 * give me +1 :rb_might: this turn."
 */
export const AHRI_CONFIDENT: CardScript = {
  name: "Ahri - Confident",
  abilities: [
    {
      id: "onEnemyMightReducedHere",
      kind: "triggered",
      trigger: {
        event: "mightChanged",
        filter: { type: "unit", controller: "enemy", location: "here" },
        mightDecreasedBy: 1,
      },
      effect: { kind: "giveMight", target: "self", amount: 1, duration: "thisTurn" },
    },
  ],
  keywords: [{ id: "disarm" }],
};
