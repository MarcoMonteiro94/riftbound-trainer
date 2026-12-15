import type { CardScript } from "../schema";

/** "I enter ready." */
export const EAGER_DRAKEHOUND: CardScript = {
  name: "Eager Drakehound",
  abilities: [
    {
      id: "enterReady",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
  ],
};
