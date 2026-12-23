import type { CardScript } from "../schema";

/**
 * "[Hidden]. Play a 2 Might Sand Soldier unit token. You may pay [order] to
 * ready it." The ready follows the token play as a Reflexive Trigger so the
 * token is on the board when the optional payment readies it.
 */
export const GUARDS: CardScript = {
  name: "Guards!",
  abilities: [],
  keywords: [{ id: "hidden" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "playToken",
        token: "Sand Soldier",
        count: 1,
        location: "chosen",
        bind: "token",
      },
      {
        kind: "doThis",
        step: {
          kind: "payToDo",
          cost: { power: ["order"] },
          step: { kind: "ready", target: { bound: "token" } },
        },
      },
    ],
  },
};
