import type { CardScript } from "../schema";

/**
 * "When you buff a friendly unit, you may pay :rb_rune_body: and exhaust this
 * to ready it." The cost is paid as the trigger is finalized; "it" is the
 * unit that was buffed.
 */
export const MISTFALL: CardScript = {
  name: "Mistfall",
  abilities: [
    {
      id: "onBuffReadySubject",
      kind: "triggered",
      trigger: {
        event: "countersChanged",
        counter: "buff",
        counterChange: "added",
        player: "you",
        filter: { type: "unit", controller: "friendly" },
      },
      optional: true,
      cost: { power: ["body"], exhaustSelf: true },
      effect: { kind: "ready", target: { bound: "it" } },
    },
  ],
};
