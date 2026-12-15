import type { CardScript } from "../schema";

/**
 * "When a unit here is returned to a player's hand, that player may pay
 * :rb_energy_1: to channel 1 rune exhausted." The player whose hand received
 * the unit decides, pays and channels.
 */
export const RIPPERS_BAY: CardScript = {
  name: "Ripper's Bay",
  abilities: [
    {
      id: "onReturnHereMayPayChannel",
      kind: "triggered",
      actor: "eventPlayer",
      optional: true,
      cost: { energy: 1 },
      trigger: { event: "returnedToHand", filter: { type: "unit", location: "here" } },
      effect: { kind: "channel", amount: 1, exhausted: true },
    },
  ],
};
