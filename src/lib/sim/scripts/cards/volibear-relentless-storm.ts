import type { CardScript } from "../schema";

/**
 * "When you play a [Mighty] unit, you may exhaust me to channel 1 rune exhausted."
 * The Legend pays `exhaustSelf` as the trigger's cost (383.3.b); the ability is
 * optional, so declining removes the trigger from the chain (405.2).
 */
export const VOLIBEAR_RELENTLESS_STORM: CardScript = {
  name: "Volibear - Relentless Storm",
  abilities: [
    {
      id: "onMightyUnitChannel",
      kind: "triggered",
      optional: true,
      trigger: {
        event: "cardPlayed",
        filter: { type: "unit", controller: "friendly", mighty: true },
      },
      cost: { exhaustSelf: true },
      effect: { kind: "channel", amount: 1, exhausted: true },
    },
  ],
};
