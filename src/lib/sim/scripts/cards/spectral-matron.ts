import type { CardScript } from "../schema";

/**
 * "When you play me, you may play a unit costing no more than [3] and no more
 * than one Power from your trash, ignoring its cost."
 */
export const SPECTRAL_MATRON: CardScript = {
  name: "Spectral Matron",
  abilities: [
    {
      id: "onPlayPlayUnit",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      optional: true,
      effect: {
        kind: "playCardFrom",
        from: "trash",
        filter: {
          type: "unit",
          cost: { op: "lte", value: 3 },
          powerCost: { op: "lte", value: 1 },
        },
        cost: { ignore: { all: true } },
      },
    },
  ],
};
