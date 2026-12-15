import type { CardScript } from "../schema";

/** "If a friendly unit died during your Beginning Phase this turn, I enter ready." */
export const SHADOW_WATCHER: CardScript = {
  name: "Shadow Watcher",
  abilities: [
    {
      id: "enterReadyIfUnitDiedInBeginning",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      condition: {
        kind: "unitDiedThisTurn",
        whose: "you",
        during: "beginningPhase",
      },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
  ],
};
