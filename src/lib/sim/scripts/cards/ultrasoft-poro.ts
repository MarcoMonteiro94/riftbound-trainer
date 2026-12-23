import type { CardScript } from "../schema";

/**
 * "[E]: Play two [1] [Might] Bird unit tokens with [Deflect]. Use this ability
 * only while I'm at a battlefield."
 */
export const ULTRASOFT_PORO: CardScript = {
  name: "Ultrasoft Poro",
  abilities: [
    {
      id: "playBirds",
      kind: "activated",
      cost: { exhaustSelf: true },
      condition: { kind: "source", filter: { location: "battlefield" } },
      effect: {
        kind: "playToken",
        token: "Bird",
        count: 2,
        location: "chosen",
        keywords: [{ id: "deflect" }],
      },
    },
  ],
};
