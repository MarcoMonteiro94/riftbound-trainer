import type { CardScript } from "../schema";

/**
 * "Your Mechs have [Deflect] and [Ganking]. I enter ready if you control
 * another Mech."
 */
export const BREAKNECK_MECH: CardScript = {
  name: "Breakneck Mech",
  abilities: [
    {
      id: "friendlyMechsKeywords",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", tags: ["Mech"] },
          op: { kind: "grantKeyword", keyword: { id: "deflect" } },
          duration: "whileSourceOnBoard",
        },
        {
          affects: { type: "unit", controller: "friendly", tags: ["Mech"] },
          op: { kind: "grantKeyword", keyword: { id: "ganking" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "enterReadyWithAnotherMech",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      condition: {
        kind: "count",
        filter: {
          type: "unit",
          controller: "friendly",
          tags: ["Mech"],
          not: { self: true },
        },
        compare: { op: "gte", value: 1 },
      },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
  ],
};
