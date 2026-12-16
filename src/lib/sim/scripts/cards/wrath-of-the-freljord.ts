import type { CardScript } from "../schema";

/** "I enter ready. [Shield 3]." */
export const WRATH_OF_THE_FRELJORD: CardScript = {
  name: "Wrath of the Freljord",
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
  keywords: [{ id: "shield", value: 3 }],
};
