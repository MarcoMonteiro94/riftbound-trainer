import type { CardScript } from "../schema";

/**
 * "If your score is not within 3 points of the Victory Score, I enter ready.
 * When I attack, you may move any number of enemy units here each with 5 Might
 * or less to their base."
 */
export const CORRUPTED_DRAGON: CardScript = {
  name: "Corrupted Dragon",
  abilities: [
    {
      id: "enterReadyAwayFromVictory",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      condition: {
        kind: "not",
        condition: { kind: "withinVictoryScore", whose: "you", distance: 3 },
      },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
    {
      id: "onAttackMayMoveEnemies",
      kind: "triggered",
      optional: true,
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            when: "resolution",
            filter: {
              type: "unit",
              controller: "enemy",
              location: "here",
              might: { op: "lte", value: 5 },
            },
            count: "anyNumber",
            bind: "units",
          },
          { kind: "move", units: { bound: "units" }, to: { baseOf: { bound: "units" } } },
        ],
      },
    },
  ],
};
