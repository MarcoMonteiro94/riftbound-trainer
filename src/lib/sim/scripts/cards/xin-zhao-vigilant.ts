import type { CardScript } from "../schema";

/**
 * "[Tank]. I enter ready if you have two or more other units in your base."
 */
export const XIN_ZHAO_VIGILANT: CardScript = {
  name: "Xin Zhao - Vigilant",
  abilities: [
    {
      id: "enterReadyWithTwoInBase",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      condition: {
        kind: "count",
        filter: { type: "unit", controller: "friendly", location: "base", self: false },
        compare: { op: "gte", value: 2 },
      },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
  ],
  keywords: [{ id: "tank" }],
};
