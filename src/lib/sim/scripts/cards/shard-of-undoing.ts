import type { CardScript } from "../schema";

/**
 * "The first time a friendly unit dies during your Beginning Phase each turn,
 * each opponent must kill one of their units." In a Duel, each opponent is the
 * opponent, who chooses which of their units to kill.
 */
export const SHARD_OF_UNDOING: CardScript = {
  name: "Shard of Undoing",
  abilities: [
    {
      id: "firstBeginningDeathOpponentKills",
      kind: "triggered",
      limit: { per: "turn", times: 1 },
      trigger: {
        event: "unitKilled",
        filter: { type: "unit", controller: "friendly" },
        condition: { kind: "phase", phase: "beginning", whose: "you" },
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            when: "resolution",
            chooser: "opponent",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "kill", target: { bound: "unit" } },
        ],
      },
    },
  ],
};
