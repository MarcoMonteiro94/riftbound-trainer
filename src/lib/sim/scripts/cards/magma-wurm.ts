import type { CardScript } from "../schema";

/** "Other friendly units enter ready.": a printed replacement over friendly entrances. */
export const MAGMA_WURM: CardScript = {
  name: "Magma Wurm",
  abilities: [
    {
      id: "othersEnterReady",
      kind: "replacement",
      event: "enterBoard",
      filter: { type: "unit", controller: "friendly", self: false },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
  ],
};
