import type { CardScript } from "../schema";

/**
 * "[Action]. When a friendly unit is played this turn, buff it. Draw 1."
 * A Delayed Trigger this turn on `cardPlayed` whose implicit `it` is the
 * permanent that entered the board (`triggers.ts`, `zones.ts`).
 */
export const RALLY_THE_TROOPS: CardScript = {
  name: "Rally the Troops",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn" },
          ability: {
            id: "buffPlayedUnit",
            kind: "triggered",
            trigger: { event: "cardPlayed", filter: { type: "unit", controller: "friendly" } },
            effect: { kind: "buff", target: { bound: "it" } },
          },
        },
      },
      { kind: "draw", amount: 1 },
    ],
  },
};
