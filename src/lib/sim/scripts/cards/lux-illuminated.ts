import type { CardScript } from "../schema";

/** "When you play a spell that costs 5 or more, give me +3 Might this turn." */
export const LUX_ILLUMINATED: CardScript = {
  name: "Lux - Illuminated",
  abilities: [
    {
      id: "onExpensiveSpellBuff",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: {
          type: "spell",
          controller: "friendly",
          cost: { op: "gte", value: 5 },
        },
      },
      effect: { kind: "giveMight", target: "self", amount: 3, duration: "thisTurn" },
    },
  ],
};
