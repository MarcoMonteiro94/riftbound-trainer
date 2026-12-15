import type { CardScript } from "../schema";

/**
 * "[Empower] — :rb_exhaust:. Disempower this, :rb_energy_1:, :rb_exhaust:: Play
 * a 3 :rb_might: Mech unit token to your base."
 */
export const HEXTECH_DISC: CardScript = {
  name: "Hextech Disc",
  abilities: [
    {
      id: "disempowerPlayMech",
      kind: "activated",
      cost: { energy: 1, exhaustSelf: true, disempowerSelf: true },
      effect: { kind: "playToken", token: "Mech", count: 1, location: "base" },
    },
  ],
  keywords: [{ id: "empower", value: { exhaustSelf: true } }],
};
