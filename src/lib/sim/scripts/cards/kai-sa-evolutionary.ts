import type { CardScript } from "../schema";

/**
 * "[Ganking]. When I conquer, you may play a spell from your trash with Energy
 * cost less than your points without paying its Energy cost. Then recycle it.
 * (You must still pay its Power cost.)"
 */
export const KAISA_EVOLUTIONARY: CardScript = {
  name: "Kai'Sa - Evolutionary",
  abilities: [
    {
      id: "onConquerPlaySpell",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      optional: true,
      effect: {
        kind: "playCardFrom",
        from: "trash",
        filter: { type: "spell", costBelowPoints: "you" },
        cost: { ignore: { energy: true } },
        afterPlay: "recycle",
      },
    },
  ],
  keywords: [{ id: "ganking" }],
};
