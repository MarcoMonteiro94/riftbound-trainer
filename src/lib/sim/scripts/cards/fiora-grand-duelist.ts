import type { CardScript } from "../schema";

/**
 * "When one of your units becomes [Mighty], you may exhaust me to channel 1
 * rune exhausted. (A unit is Mighty while it has 5+ Might.)"
 */
export const FIORA_GRAND_DUELIST: CardScript = {
  name: "Fiora - Grand Duelist",
  abilities: [
    {
      id: "onUnitBecameMightyChannel",
      kind: "triggered",
      optional: true,
      cost: { exhaustSelf: true },
      trigger: { event: "becameMighty", filter: { type: "unit", controller: "friendly" } },
      effect: { kind: "channel", amount: 1, exhausted: true },
    },
  ],
};
