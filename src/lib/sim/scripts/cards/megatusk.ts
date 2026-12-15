import type { CardScript } from "../schema";

/** "Spend 3 XP: Give your units here [Ganking] this turn." */
export const MEGATUSK: CardScript = {
  name: "Megatusk",
  abilities: [
    {
      id: "spendXpGanking",
      kind: "activated",
      cost: { spendXp: 3 },
      effect: {
        kind: "grantKeyword",
        target: { type: "unit", controller: "friendly", location: "here" },
        keyword: "ganking",
        duration: "thisTurn",
      },
    },
  ],
};
