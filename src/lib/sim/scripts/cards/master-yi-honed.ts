import type { CardScript } from "../schema";

/** "[Ganking]. I enter ready.": Ganking is the Standard Move rule (810); the entrance is a replacement (369.3). */
export const MASTER_YI_HONED: CardScript = {
  name: "Master Yi - Honed",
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
  keywords: [{ id: "ganking" }],
};
