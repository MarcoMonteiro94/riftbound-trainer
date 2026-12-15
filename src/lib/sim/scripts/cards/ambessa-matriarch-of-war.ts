import type { CardScript } from "../schema";

/**
 * "When you empower something else, empower me. (I become Empowered if I'm not
 * already.) Disempower me, :rb_rune_rainbow:, :rb_exhaust:: Ready a unit."
 */
export const AMBESSA_MATRIARCH_OF_WAR: CardScript = {
  name: "Ambessa - Matriarch of War",
  abilities: [
    {
      id: "onEmpowerElseEmpowerMe",
      kind: "triggered",
      trigger: { event: "becameEmpowered", player: "you", filter: { self: false } },
      effect: { kind: "empower", target: "self" },
    },
    {
      id: "disempowerExhaustReadyUnit",
      kind: "activated",
      cost: { disempowerSelf: true, power: ["A"], exhaustSelf: true },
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
