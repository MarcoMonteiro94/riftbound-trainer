import type { CardScript } from "../schema";

/**
 * "[Empower] — :rb_exhaust: (Pay the cost: Empower me. Use only if not
 * Empowered.) Disempower this, :rb_energy_1:, :rb_exhaust:: Draw 1."
 */
export const QUESTIONABLE_TOME: CardScript = {
  name: "Questionable Tome",
  abilities: [
    {
      id: "disempowerDraw",
      kind: "activated",
      cost: { disempowerSelf: true, energy: 1, exhaustSelf: true },
      effect: { kind: "draw", amount: 1 },
    },
  ],
  keywords: [{ id: "empower", value: { exhaustSelf: true } }],
};
