import type { CardScript } from "../schema";

/**
 * "[Level 6][>] Your units have +1 :rb_might:. [Level 11][>] Your units enter
 * ready." The Level 11 entrance is a Replacement over friendly entrances with
 * the same XP condition (824); the schema's dependent keyword only carries
 * passive, activated or triggered text.
 */
export const MASTER_YI_WUJU_MASTER: CardScript = {
  name: "Master Yi - Wuju Master",
  abilities: [
    {
      id: "level11EnterReady",
      kind: "replacement",
      event: "enterBoard",
      filter: { type: "unit", controller: "friendly" },
      condition: { kind: "xp", whose: "you", compare: { op: "gte", value: 11 } },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
  ],
  keywords: [
    {
      id: "level",
      value: 6,
      ability: {
        id: "levelMight",
        kind: "passive",
        effects: [
          {
            affects: { type: "unit", controller: "friendly" },
            op: { kind: "modifyMight", amount: 1 },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
