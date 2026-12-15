import type { CardScript } from "../schema";

/** "When you buff me, ready me." */
export const SIMIAN_ANCESTOR: CardScript = {
  name: "Simian Ancestor",
  abilities: [
    {
      id: "onBuffedReady",
      kind: "triggered",
      trigger: {
        event: "countersChanged",
        counter: "buff",
        counterChange: "added",
        player: "you",
        filter: { self: true },
      },
      effect: { kind: "ready", target: "self" },
    },
  ],
};
