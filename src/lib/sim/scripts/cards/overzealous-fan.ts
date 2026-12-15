import type { CardScript } from "../schema";

/**
 * "When I defend, you may kill me to move an attacking unit to its base." The
 * optional kill is the Triggered Ability's base cost (383.3.a–b); in Combat
 * the attacker is an enemy unit in combat.
 */
export const OVERZEALOUS_FAN: CardScript = {
  name: "Overzealous Fan",
  abilities: [
    {
      id: "onDefendKillMoveAttacker",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "defender", filter: { self: true } },
      optional: true,
      cost: { killSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy", inCombat: true },
            count: { exact: 1 },
            bind: "attacker",
          },
          {
            kind: "move",
            units: { bound: "attacker" },
            to: { baseOf: { bound: "attacker" } },
          },
        ],
      },
    },
  ],
};
