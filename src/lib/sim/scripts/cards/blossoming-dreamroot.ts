import type { CardScript } from "../schema";

/**
 * "[Deploy]. When you win a combat here, draw 1."
 */
export const BLOSSOMING_DREAMROOT: CardScript = {
  name: "Blossoming Dreamroot",
  abilities: [
    {
      id: "onWinCombatHere",
      kind: "triggered",
      trigger: { event: "combatEnded", combatResult: "win", here: true },
      effect: { kind: "draw", amount: 1 },
    },
  ],
  keywords: [{ id: "deploy" }],
};
