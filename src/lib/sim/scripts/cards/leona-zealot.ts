import type { CardScript } from "../schema";

/**
 * "If an opponent's score is within 3 points of the Victory Score, I enter ready.
 * Stunned enemy units here have -8 Might, to a minimum of 1 Might."
 */
export const LEONA_ZEALOT: CardScript = {
  name: "Leona - Zealot",
  abilities: [
    {
      id: "enterReadyNearVictory",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      condition: { kind: "withinVictoryScore", whose: "opponent", distance: 3 },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
    {
      id: "stunnedEnemiesHereMinusEight",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "enemy", location: "here", stunned: true },
          op: { kind: "modifyMight", amount: -8, min: 1 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
