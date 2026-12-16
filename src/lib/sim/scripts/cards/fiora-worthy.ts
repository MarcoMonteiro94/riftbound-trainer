import type { CardScript } from "../schema";

/**
 * "When a unit you control becomes [Mighty], you may pay :rb_rune_order: to
 * ready it."
 */
export const FIORA_WORTHY: CardScript = {
  name: "Fiora - Worthy",
  abilities: [
    {
      id: "onBecameMightyMayPayReady",
      kind: "triggered",
      trigger: { event: "becameMighty", filter: { type: "unit", controller: "friendly" } },
      optional: true,
      cost: { power: ["order"] },
      effect: { kind: "ready", target: { bound: "it" } },
    },
  ],
};
