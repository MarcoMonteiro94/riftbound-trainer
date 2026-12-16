import type { CardScript } from "../schema";

/**
 * "[Ganking]. If I have moved twice this turn, I don't take damage." All
 * damage to this unit is replaced with nothing while it Moved twice this turn.
 */
export const KAYN_UNLEASHED: CardScript = {
  name: "Kayn - Unleashed",
  abilities: [
    {
      id: "movedTwiceNoDamage",
      kind: "replacement",
      event: "dealDamage",
      filter: { self: true },
      condition: {
        kind: "movedTimesThisTurn",
        compare: { op: "gte", value: 2 },
      },
      mode: "instead",
      replaceWith: "skip",
    },
  ],
  keywords: [{ id: "ganking" }],
};
