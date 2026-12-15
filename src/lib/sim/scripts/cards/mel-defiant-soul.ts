import type { CardScript } from "../schema";

/**
 * "[Empower] — Discard a spell. When I become [Empowered], banish an enemy
 * unit at a battlefield with 3 Might or less."
 */
export const MEL_DEFIANT_SOUL: CardScript = {
  name: "Mel - Defiant Soul",
  abilities: [
    {
      id: "onEmpoweredBanish",
      kind: "triggered",
      trigger: { event: "becameEmpowered", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: {
              type: "unit",
              controller: "enemy",
              location: "battlefield",
              might: { op: "lte", value: 3 },
            },
            count: { exact: 1 },
            bind: "enemy",
          },
          { kind: "banish", target: { bound: "enemy" } },
        ],
      },
    },
  ],
  keywords: [{ id: "empower", value: { discard: { count: 1, filter: { type: "spell" } } } }],
};
