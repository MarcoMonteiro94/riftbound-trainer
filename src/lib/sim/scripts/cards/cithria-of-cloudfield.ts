import type { CardScript } from "../schema";

/** "When you play another unit, buff me." */
export const CITHRIA_OF_CLOUDFIELD: CardScript = {
  name: "Cithria of Cloudfield",
  abilities: [
    {
      id: "onPlayAnotherUnitBuffSelf",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { type: "unit", self: false },
        player: "you",
      },
      effect: { kind: "buff", target: "self" },
    },
  ],
};
