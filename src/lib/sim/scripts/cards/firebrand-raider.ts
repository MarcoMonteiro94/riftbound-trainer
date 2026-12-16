import type { CardScript } from "../schema";

/**
 * "I enter ready. When you play me, ready all enemy units. Other units enter
 * ready. Units don't ready during the Awaken Phase."
 */
export const FIREBRAND_RAIDER: CardScript = {
  name: "Firebrand Raider",
  abilities: [
    {
      id: "unitsEnterReady",
      kind: "replacement",
      event: "enterBoard",
      filter: { type: "unit" },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
    {
      id: "onPlayReadyEnemyUnits",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "ready", target: { type: "unit", controller: "enemy" } },
    },
    {
      id: "noReadyDuringAwaken",
      kind: "passive",
      condition: { kind: "phase", phase: "awaken" },
      effects: [
        {
          affects: { type: "unit" },
          op: { kind: "restriction", action: "ready" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
