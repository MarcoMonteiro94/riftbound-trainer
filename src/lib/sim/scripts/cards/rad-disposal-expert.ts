import type { CardScript } from "../schema";

/**
 * "[Disarm]. I enter ready if you control no other units."
 */
export const DISPOSAL_EXPERT: CardScript = {
  name: "Disposal Expert",
  abilities: [
    {
      id: "enterReadyAlone",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      condition: {
        kind: "count",
        filter: { type: "unit", controller: "friendly" },
        compare: { op: "eq", value: 0 },
      },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
  ],
  keywords: [{ id: "disarm" }],
};
