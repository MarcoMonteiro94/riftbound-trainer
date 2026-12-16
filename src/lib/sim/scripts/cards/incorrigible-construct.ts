import type { CardScript } from "../schema";

/**
 * "[Show Off] a Mech. I enter ready if you showed off."
 */
export const INCORRIGIBLE_CONSTRUCT: CardScript = {
  name: "Incorrigible Construct",
  abilities: [
    {
      id: "enterReadyIfShowedOff",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: { kind: "bound", bound: "showedOff" },
      },
      effect: { kind: "ready", target: "self" },
    },
  ],
  keywords: [
    {
      id: "showOff",
      showOff: { filter: { type: "unit", tags: ["Mech"] }, count: 1 },
    },
  ],
};
