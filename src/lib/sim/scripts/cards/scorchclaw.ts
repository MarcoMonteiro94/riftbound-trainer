import type { CardScript } from "../schema";

/**
 * "[Hunt 2] (When I conquer or hold, gain 2 XP.)
 * [Level 3][>] I have +1 :rb_might: and enter ready."
 * The Level passive is the keyword's dependent ability (824); the entrance
 * readiness is a Replacement with the same XP condition at 3+ XP.
 */
export const SCORCHCLAW: CardScript = {
  name: "Scorchclaw",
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
  keywords: [
    { id: "hunt", value: 2 },
    {
      id: "level",
      value: 3,
      ability: {
        id: "levelMight",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "modifyMight", amount: 1 },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
