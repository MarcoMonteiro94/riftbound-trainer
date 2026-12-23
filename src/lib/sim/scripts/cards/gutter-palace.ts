import type { CardScript } from "../schema";

/**
 * "At the start of your Beginning Phase, if you have exactly 4 cards in hand
 * and exactly 4 units at battlefields, you win the game.
 * Discard 1, :rb_exhaust:: Play a 1 :rb_might: Bird unit token with [Deflect]."
 */
export const GUTTER_PALACE: CardScript = {
  name: "Gutter Palace",
  abilities: [
    {
      id: "beginningWin",
      kind: "triggered",
      trigger: {
        event: "phaseStarted",
        phase: "beginning",
        player: "you",
        condition: {
          kind: "all",
          conditions: [
            { kind: "handSize", whose: "you", compare: { op: "eq", value: 4 } },
            {
              kind: "count",
              filter: { type: "unit", controller: "friendly", location: "battlefield" },
              compare: { op: "eq", value: 4 },
            },
          ],
        },
      },
      effect: { kind: "winTheGame" },
    },
    {
      id: "discardPlayBird",
      kind: "activated",
      cost: { discard: { count: 1 }, exhaustSelf: true },
      effect: {
        kind: "playToken",
        token: "Bird",
        count: 1,
        location: "chosen",
        keywords: [{ id: "deflect" }],
      },
    },
  ],
};
