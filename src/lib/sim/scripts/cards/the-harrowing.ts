import type { CardScript } from "../schema";

/** "Play a unit from your trash, ignoring its Energy cost." */
export const THE_HARROWING: CardScript = {
  name: "The Harrowing",
  abilities: [],
  effect: {
    kind: "playCardFrom",
    from: "trash",
    filter: { type: "unit" },
    cost: { ignore: { energy: true } },
  },
};
