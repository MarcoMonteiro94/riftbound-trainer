import type { CardScript } from "../schema";

/**
 * "[Ambush]. Enemy units here with less Might than me don't deal combat
 * damage. When I hold, draw 1."
 */
export const VILEMAW: CardScript = {
  name: "Vilemaw",
  abilities: [
    {
      id: "weakerEnemiesNoCombatDamage",
      kind: "passive",
      effects: [
        {
          affects: {
            type: "unit",
            controller: "enemy",
            location: "here",
            mightBelowSource: true,
          },
          op: { kind: "restriction", action: "dealCombatDamage" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "onHoldDraw",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: { kind: "draw", amount: 1 },
    },
  ],
  keywords: [{ id: "ambush" }],
};
