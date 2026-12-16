import type { CardScript } from "../schema";

/**
 * "When a combat that I was in ends, empower me. / [Empowered][>] I have +2
 * :rb_might:."
 */
export const MOURNFUL_WITNESS: CardScript = {
  name: "Mournful Witness",
  abilities: [
    {
      id: "onCombatEndedEmpower",
      kind: "triggered",
      trigger: { event: "combatEnded", filter: { self: true } },
      effect: { kind: "empower", target: "self" },
    },
  ],
  keywords: [
    {
      id: "empowered",
      ability: {
        id: "empoweredMight",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "modifyMight", amount: 2 },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
