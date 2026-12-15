import type { CardScript } from "../schema";

/** "When you discard me, you may pay [fury] to play me." */
export const FLAME_CHOMPERS: CardScript = {
  name: "Flame Chompers",
  abilities: [
    {
      id: "onDiscardPlayMe",
      kind: "triggered",
      zone: "trash",
      trigger: { event: "discarded", filter: { self: true } },
      optional: true,
      cost: { power: ["fury"] },
      effect: {
        kind: "playCardFrom",
        from: "trash",
        filter: { type: "unit", self: true },
        cost: { ignore: { all: true } },
      },
    },
  ],
};
