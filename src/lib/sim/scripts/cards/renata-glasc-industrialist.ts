import type { CardScript } from "../schema";

/** "Your tokens enter ready." */
export const RENATA_GLASC_INDUSTRIALIST: CardScript = {
  name: "Renata Glasc - Industrialist",
  abilities: [
    {
      id: "tokensEnterReady",
      kind: "replacement",
      event: "enterBoard",
      filter: { token: true, controller: "friendly" },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
  ],
};
