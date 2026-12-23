import type { CardScript } from "../schema";

/**
 * "[Hidden]. Play a 2 Might Sand Soldier unit token. Then do this: You may pay
 * [C] to ready it." (errata oficial) The ready is a Reflexive Trigger (388.1)
 * in its own chain item after the token play; the optional Order payment is
 * part of that item's resolution, so the token is on the board and there is a
 * response window before it.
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
