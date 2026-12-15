import type { CardScript } from "../schema";

/**
 * "[Empower] :rb_energy_1::rb_rune_order: (:rb_energy_1::rb_rune_order:: Empower me.)
 * [Empowered][>][>>][Deathknell][>] Play two 1 :rb_might: Recruit unit tokens to your base.
 * (When I die while Empowered, get the effect.)"
 *
 * The Deathknell trigger reads the source while it is still on the board, so `sourceEmpowered`
 * gates the effect to deaths while Empowered (383.2.c.3, 808.1.c).
 */
export const NOXIAN_EMISSARY: CardScript = {
  name: "Noxian Emissary",
  abilities: [],
  keywords: [
    { id: "empower", value: { energy: 1, power: ["order"] } },
    {
      id: "deathknell",
      ability: {
        id: "empoweredDeathknell",
        kind: "triggered",
        trigger: {
          event: "unitKilled",
          filter: { self: true },
          condition: { kind: "sourceEmpowered" },
        },
        effect: { kind: "playToken", token: "Recruit", count: 2, location: "base" },
      },
    },
  ],
};
