import type { CardScript } from "../schema";

/**
 * "[Ambush]. When I win a combat, draw 1. (I win if I remain after combat.)"
 * The `combatEnded` subjects are the units still at the battlefield, so a unit
 * that died or was recalled does not trigger it.
 */
export const NIDALEE_CAT_FORM: CardScript = {
  name: "Nidalee - Cat Form",
  abilities: [
    {
      id: "onWinCombatDraw",
      kind: "triggered",
      trigger: { event: "combatEnded", filter: { self: true } },
      effect: { kind: "draw", amount: 1 },
    },
  ],
  keywords: [{ id: "ambush" }],
};
