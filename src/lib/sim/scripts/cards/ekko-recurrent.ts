import type { CardScript } from "../schema";

/**
 * "[Accelerate]. [Deathknell] — Recycle me to ready your runes."
 * `self` in a Deathknell effect reads the card where it went (the Trash).
 */
export const EKKO_RECURRENT: CardScript = {
  name: "Ekko - Recurrent",
  abilities: [],
  keywords: [
    { id: "accelerate" },
    {
      id: "deathknell",
      ability: {
        id: "deathknellRecycleReady",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: {
          kind: "sequence",
          steps: [
            { kind: "recycle", target: "self" },
            { kind: "ready", target: { type: "rune", controller: "friendly" } },
          ],
        },
      },
    },
  ],
};
