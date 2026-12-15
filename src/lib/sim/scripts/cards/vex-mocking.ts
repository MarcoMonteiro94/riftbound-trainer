import type { CardScript } from "../schema";

/**
 * "[Shield]. [Tank]. When you [Stun] an enemy unit at a battlefield, you may
 * move me to that battlefield."
 */
export const VEX_MOCKING: CardScript = {
  name: "Vex - Mocking",
  abilities: [
    {
      id: "onStunEnemyAtBattlefieldMayMove",
      kind: "triggered",
      trigger: {
        event: "stunned",
        player: "you",
        filter: { type: "unit", controller: "enemy", location: "battlefield" },
      },
      effect: {
        kind: "may",
        step: { kind: "move", units: "self", to: { locationOf: { bound: "it" } } },
      },
    },
  ],
  keywords: [{ id: "shield" }, { id: "tank" }],
};
