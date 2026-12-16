import type { CardScript } from "../schema";

/**
 * "[Hidden]. [Show Off] a card with [Hidden]. When you play me, if you showed
 * off, [Add] :rb_rune_rainbow:."
 */
export const GUTTER_GUARDIAN: CardScript = {
  name: "Gutter Guardian",
  abilities: [
    {
      id: "onPlayShowedOffAdd",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "if",
        condition: { kind: "bound", bound: "showedOff" },
        then: { kind: "add", power: ["A"] },
      },
    },
  ],
  keywords: [
    { id: "hidden" },
    { id: "showOff", showOff: { filter: { keyword: "hidden" }, count: 1 } },
  ],
};
