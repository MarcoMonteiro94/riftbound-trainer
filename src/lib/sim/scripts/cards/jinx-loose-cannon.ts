import type { CardScript } from "../schema";

/** "At start of your Beginning Phase, draw 1 if you have one or fewer cards in your hand." */
export const JINX_LOOSE_CANNON: CardScript = {
  name: "Jinx - Loose Cannon",
  abilities: [
    {
      id: "beginningDraw",
      kind: "triggered",
      trigger: {
        event: "phaseStarted",
        phase: "beginning",
        player: "you",
        condition: { kind: "handSize", whose: "you", compare: { op: "lte", value: 1 } },
      },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
