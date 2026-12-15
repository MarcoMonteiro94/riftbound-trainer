import type { CardScript } from "../schema";

/** "When you choose me with a spell, draw 1." */
export const JAE_MEDARDA: CardScript = {
  name: "Jae Medarda",
  abilities: [
    {
      id: "onSpellChooseDraw",
      kind: "triggered",
      trigger: {
        event: "targeted",
        sourceType: "spell",
        player: "you",
        filter: { self: true },
      },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
