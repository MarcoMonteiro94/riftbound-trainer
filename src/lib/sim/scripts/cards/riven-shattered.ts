import type { CardScript } from "../schema";

/**
 * "[Weaponmaster]. When I attack, choose an enemy unit here. Deal 2 to it for
 * each Equipment attached to me."
 */
export const RIVEN_SHATTERED: CardScript = {
  name: "Riven - Shattered",
  abilities: [
    {
      id: "onAttackDealPerEquipment",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy", location: "here" },
            count: { exact: 1 },
            bind: "enemy",
          },
          {
            kind: "deal",
            target: { bound: "enemy" },
            amount: {
              multiply: {
                factor: 2,
                amount: {
                  countOf: { type: "gear", tags: ["Equipment"], attachedTo: "self" },
                },
              },
            },
          },
        ],
      },
    },
  ],
  keywords: [{ id: "weaponmaster" }],
};
