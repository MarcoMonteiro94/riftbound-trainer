import type { CardScript } from "../schema";

/**
 * "When you play a unit, you may pay :rb_energy_1: to gain 1 XP.
 * Spend 3 XP, :rb_exhaust:: Ready a unit."
 */
export const BLOOD_ROSE: CardScript = {
  name: "Blood Rose",
  abilities: [
    {
      id: "onPlayUnitMayPayGainXp",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { type: "unit", controller: "friendly" } },
      effect: {
        kind: "payToDo",
        cost: { energy: 1 },
        step: { kind: "gainXp", amount: 1 },
      },
    },
    {
      id: "spendXpReadyUnit",
      kind: "activated",
      cost: { spendXp: 3, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          { kind: "ready", target: { bound: "unit" } },
        ],
      },
    },
  ],
};
