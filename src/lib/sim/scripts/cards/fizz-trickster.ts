import type { CardScript } from "../schema";

/**
 * "When you play me, you may play a spell from your trash with Energy cost no
 * more than [3], ignoring its Energy cost. Recycle that spell after you play
 * it. (You must still pay its Power cost.)"
 */
export const FIZZ_TRICKSTER: CardScript = {
  name: "Fizz - Trickster",
  abilities: [
    {
      id: "onPlayRecycleSpell",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      optional: true,
      effect: {
        kind: "playCardFrom",
        from: "trash",
        filter: { type: "spell", cost: { op: "lte", value: 3 } },
        cost: { ignore: { energy: true } },
        afterPlay: "recycle",
      },
    },
  ],
};
