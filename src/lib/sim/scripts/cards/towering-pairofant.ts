import type { CardScript } from "../schema";

/** "[Assault]. If a unit died this turn, I enter ready." */
export const TOWERING_PAIROFANT: CardScript = {
  name: "Towering Pairofant",
  abilities: [
    {
      id: "enterReadyIfUnitDied",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      condition: {
        kind: "any",
        conditions: [
          { kind: "unitDiedThisTurn", whose: "you" },
          { kind: "unitDiedThisTurn", whose: "opponent" },
        ],
      },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
  ],
  keywords: [{ id: "assault" }],
};
