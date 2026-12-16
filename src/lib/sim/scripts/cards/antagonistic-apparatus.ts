import type { CardScript } from "../schema";

/**
 * "I enter ready. When you play me, play a ready 3 :rb_might: Mech unit token
 * here."
 */
export const ANTAGONISTIC_APPARATUS: CardScript = {
  name: "Antagonistic Apparatus",
  abilities: [
    {
      id: "enterReady",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
    {
      id: "onPlayReadyMech",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "playToken",
        token: "Mech",
        count: 1,
        location: "here",
        exhausted: false,
      },
    },
  ],
};
