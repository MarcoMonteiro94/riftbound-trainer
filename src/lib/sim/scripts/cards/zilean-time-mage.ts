import type { CardScript } from "../schema";

/**
 * "Once each turn, if you would play a token unit while I'm at a battlefield,
 * you may play that token and an additional copy of it instead."
 */
export const ZILEAN_TIME_MAGE: CardScript = {
  name: "Zilean - Time Mage",
  abilities: [
    {
      id: "additionalTokenCopy",
      kind: "replacement",
      event: "playToken",
      filter: { type: "unit", token: true, controller: "friendly" },
      condition: { kind: "source", filter: { location: "battlefield" } },
      limit: { per: "turn", times: 1 },
      mode: "as",
      may: true,
      replaceWith: [{ kind: "modifyPlayToken", additionalCopies: 1 }],
    },
  ],
};
