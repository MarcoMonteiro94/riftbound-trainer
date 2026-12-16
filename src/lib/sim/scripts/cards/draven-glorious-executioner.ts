import type { CardScript } from "../schema";

/** "When you win a combat, draw 1. (You win if only your units remain after combat.)" */
export const DRAVEN_GLORIOUS_EXECUTIONER: CardScript = {
  name: "Draven - Glorious Executioner",
  abilities: [
    {
      id: "onWinCombatDraw",
      kind: "triggered",
      trigger: { event: "combatEnded", player: "you" },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
