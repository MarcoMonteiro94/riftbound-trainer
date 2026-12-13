import type { CardScript } from "../schema";

/** "I enter ready.": a mandatory replacement of its own entrance (369.3). */
export const VANGUARD_ATTENDANT: CardScript = {
  name: "Vanguard Attendant",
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
