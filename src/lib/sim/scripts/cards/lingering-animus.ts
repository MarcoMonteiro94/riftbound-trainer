import type { CardScript } from "../schema";

/**
 * "I enter ready if a friendly unit or gear died this turn."
 */
export const LINGERING_ANIMUS: CardScript = {
  name: "Lingering Animus",
  abilities: [
    {
      id: "enterReadyIfFriendlyDied",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      condition: { kind: "unitDiedThisTurn", whose: "you" },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
  ],
};
