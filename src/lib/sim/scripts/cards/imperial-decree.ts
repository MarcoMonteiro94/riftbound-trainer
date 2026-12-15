import type { CardScript } from "../schema";

/**
 * "[Action] When any unit takes damage this turn, kill it.": a Delayed Trigger
 * for this turn over any `damageDealt`; "it" is the unit that took damage.
 * Fully prevented damage deals nothing (438.4) and does not trigger it.
 */
export const IMPERIAL_DECREE: CardScript = {
  name: "Imperial Decree",
  abilities: [],
  effect: {
    kind: "createDelayed",
    delayed: {
      window: { duration: "thisTurn" },
      ability: {
        id: "killDamagedUnit",
        kind: "triggered",
        trigger: { event: "damageDealt" },
        effect: { kind: "kill", target: { bound: "it" } },
      },
    },
  },
};
