import type { CardScript } from "../schema";

/**
 * "[Level 3][>] I enter ready." The entrance is a Replacement with the XP
 * condition, like Scorchclaw's level readiness; the card has no other Level
 * text to carry on a dependent keyword.
 */
export const BANDLE_SOLDIER: CardScript = {
  name: "Bandle Soldier",
  abilities: [
    {
      id: "levelEnterReady",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      condition: { kind: "xp", whose: "you", compare: { op: "gte", value: 3 } },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
  ],
};
