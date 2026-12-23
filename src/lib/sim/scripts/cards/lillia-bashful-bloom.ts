import type { CardScript } from "../schema";

/**
 * "[4], [Exhaust]: Play a ready 3 :rb_might: Sprite unit token with
 * [Temporary]. This ability costs [1] less for each friendly unit with
 * [Temporary]."
 */
export const LILLIA_BASHFUL_BLOOM: CardScript = {
  name: "Lillia - Bashful Bloom",
  abilities: [
    {
      id: "playSprite",
      kind: "activated",
      cost: { energy: 4, exhaustSelf: true },
      effect: {
        kind: "playToken",
        token: "Sprite",
        count: 1,
        location: "chosen",
        exhausted: false,
        keywords: [{ id: "temporary" }],
      },
    },
    {
      id: "playSpriteDiscount",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "modifyCost",
            appliesTo: "activated",
            discount: {
              amount: {
                countOf: { type: "unit", controller: "friendly", keyword: "temporary" },
              },
            },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
