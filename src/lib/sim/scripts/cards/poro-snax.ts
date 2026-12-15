import type { CardScript } from "../schema";

/**
 * "When you play this, draw 1. :rb_energy_1::rb_rune_calm:, :rb_exhaust:,
 * Kill this: Draw 1."
 */
export const PORO_SNAX: CardScript = {
  name: "Poro Snax",
  abilities: [
    {
      id: "onPlayDraw",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "draw", amount: 1 },
    },
    {
      id: "killSelfDraw",
      kind: "activated",
      cost: { energy: 1, power: ["calm"], exhaustSelf: true, killSelf: true },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
