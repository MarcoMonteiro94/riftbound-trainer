import type { CardScript } from "../schema";

/**
 * "[Accelerate]. When I attack, if you control 4 or fewer runes, deal 2 to
 * all enemy units here."
 */
export const RENEKTON_RAGE_FUELED: CardScript = {
  name: "Renekton - Rage Fueled",
  abilities: [
    {
      id: "onAttackDealWithFewRunes",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      effect: {
        kind: "if",
        condition: {
          kind: "count",
          filter: { type: "rune", controller: "friendly" },
          compare: { op: "lte", value: 4 },
        },
        then: {
          kind: "deal",
          target: { type: "unit", controller: "enemy", location: "here" },
          amount: 2,
        },
      },
    },
  ],
  keywords: [{ id: "accelerate" }],
};
