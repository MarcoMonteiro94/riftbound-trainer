import type { CardScript } from "../schema";

/**
 * "[Reaction]. Choose one — Choose up to 3 cards from opponents' trashes.
 * Their owners recycle them. / Draw 1." ([Reaction] comes from the printed
 * card.) Recycling goes through `recycle`, which sends each card to its owner's
 * deck and asks that owner for the order.
 */
export const DISPOSAL_ORDER: CardScript = {
  name: "Disposal Order",
  abilities: [],
  effect: {
    kind: "chooseMode",
    count: 1,
    modes: [
      {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { zone: "trash", controller: "enemy" },
            count: { upTo: 3 },
            bind: "cards",
          },
          { kind: "recycle", target: { bound: "cards" } },
        ],
      },
      { kind: "draw", amount: 1 },
    ],
  },
};
