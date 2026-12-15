import type { CardScript } from "../schema";

/**
 * "When I attack, you may pay :rb_energy_1: to move an enemy unit here to its base."
 * The optional cost is the Triggered Ability's base cost (383.3.a–b).
 */
export const SINISTER_PORO: CardScript = {
  name: "Sinister Poro",
  abilities: [
    {
      id: "onAttackPayMoveEnemy",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      optional: true,
      cost: { energy: 1 },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy", location: "here" },
            count: { exact: 1 },
            bind: "enemy",
          },
          { kind: "move", units: { bound: "enemy" }, to: { baseOf: { bound: "enemy" } } },
        ],
      },
    },
  ],
};
