import type { CardScript } from "../schema";

/**
 * "If you would reveal cards from a deck, look at the top card first. You may
 * recycle it. Then reveal those cards."
 */
export const VOID_HATCHLING: CardScript = {
  name: "Void Hatchling",
  abilities: [
    {
      id: "lookFirstThenReveal",
      kind: "replacement",
      event: "revealFromDeck",
      filter: {},
      condition: { kind: "eventPlayerIs", player: "you" },
      mode: "as",
      replaceWith: [
        { kind: "look", amount: 1, bind: "first" },
        {
          kind: "if",
          condition: { kind: "bound", bound: "first" },
          then: {
            kind: "may",
            step: { kind: "recycle", target: { bound: "first" } },
          },
        },
      ],
    },
  ],
};
