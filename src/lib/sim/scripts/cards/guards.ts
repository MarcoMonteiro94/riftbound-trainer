import type { CardScript } from "../schema";

/**
 * "[Hidden]. Play a 2 Might Sand Soldier unit token. You may pay [order] to
 * ready it." Everything resolves in one item: the text has no "Do this", so
 * there is no Reflexive Trigger (388.1) and no extra window; the optional
 * payment is part of the spell's effect, after the token play.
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
        location: "base",
        bind: "token",
      },
      {
        kind: "payToDo",
        cost: { power: ["order"] },
        step: { kind: "ready", target: { bound: "token" } },
      },
    ],
  },
};
