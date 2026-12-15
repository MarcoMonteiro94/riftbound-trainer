import type { CardScript } from "../schema";

/** "[Equip] — :rb_rune_chaos:, Recycle 2 cards from your trash." */
export const LAST_RITES: CardScript = {
  name: "Last Rites",
  abilities: [],
  keywords: [
    {
      id: "equip",
      value: { power: ["chaos"], recycleFromTrash: { count: 2 } },
    },
  ],
};
