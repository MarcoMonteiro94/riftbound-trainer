import type { CardScript } from "../schema";

/**
 * "When you hold, gain 1 XP. / Spend 3 XP, :rb_exhaust:: Draw 1." A legend:
 * its Hold Trigger and activated ability work from the Legend Zone (107).
 */
export const POPPY_KEEPER_OF_THE_HAMMER: CardScript = {
  name: "Poppy - Keeper of the Hammer",
  abilities: [
    {
      id: "onHoldGainXp",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", player: "you" },
      effect: { kind: "gainXp", amount: 1 },
    },
    {
      id: "spendXpDraw",
      kind: "activated",
      cost: { spendXp: 3, exhaustSelf: true },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
