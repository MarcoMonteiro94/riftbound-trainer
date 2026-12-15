import type { CardScript } from "../schema";

/** "I enter ready if you have a card with my name in your trash." */
export const SHADOW_ASSASSIN: CardScript = {
  name: "Shadow Assassin",
  abilities: [
    {
      id: "enterReadyWithNameInTrash",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      condition: {
        kind: "count",
        filter: { zone: "trash", controller: "friendly", sameName: true },
        compare: { op: "gte", value: 1 },
      },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
  ],
};
