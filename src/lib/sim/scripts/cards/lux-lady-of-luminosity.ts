import type { CardScript } from "../schema";

/** "When you play a spell that costs 5 or more, draw 1." A Play Effect of the spell, not of the legend. */
export const LUX_LADY_OF_LUMINOSITY: CardScript = {
  name: "Lux - Lady of Luminosity",
  abilities: [
    {
      id: "onExpensiveSpellDraw",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: {
          type: "spell",
          controller: "friendly",
          cost: { op: "gte", value: 5 },
        },
      },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
