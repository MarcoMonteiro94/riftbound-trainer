import type { CardScript } from "../schema";

/**
 * "When you play this, gain 1 XP.
 * [Equip] — Spend 1 XP."
 */
export const SHEPHERD_S_HEIRLOOM: CardScript = {
  name: "Shepherd's Heirloom",
  abilities: [
    {
      id: "onPlayGainXp",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "gainXp", amount: 1 },
    },
  ],
  keywords: [{ id: "equip", value: { spendXp: 1 } }],
};
