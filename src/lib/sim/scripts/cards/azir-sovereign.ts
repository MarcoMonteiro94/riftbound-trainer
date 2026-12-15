import type { CardScript } from "../schema";

/**
 * "[Accelerate] (You may pay [1][order] as an additional cost to have me enter
 * ready.) When I attack, you may move any number of your token units to this
 * battlefield."
 */
export const AZIR_SOVEREIGN: CardScript = {
  name: "Azir - Sovereign",
  abilities: [
    {
      id: "onAttackMayMoveTokens",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      optional: true,
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly", token: true },
            count: "anyNumber",
            bind: "tokens",
          },
          { kind: "move", units: { bound: "tokens" }, to: "here" },
        ],
      },
    },
  ],
  keywords: [{ id: "accelerate" }],
};
