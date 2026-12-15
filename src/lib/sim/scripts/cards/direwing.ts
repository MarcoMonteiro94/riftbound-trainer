import type { CardScript } from "../schema";

/** "I enter ready if you control another Dragon." */
export const DIREWING: CardScript = {
  name: "Direwing",
  abilities: [
    {
      id: "enterReadyWithAnotherDragon",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      condition: {
        kind: "count",
        filter: {
          type: "unit",
          controller: "friendly",
          tags: ["Dragon"],
          not: { self: true },
        },
        compare: { op: "gte", value: 1 },
      },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
  ],
};
