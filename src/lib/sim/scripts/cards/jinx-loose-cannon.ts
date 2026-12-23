import type { CardScript } from "../schema";

/**
 * "At start of your Beginning Phase, draw 1 if you have one or fewer cards
 * in your hand." 383.2.a.1 (the Loose Cannon example): "draw 1 if…" is not
 * immediately after the trigger condition, so it is part of the effect and
 * checked while resolving.
 */
export const JINX_LOOSE_CANNON: CardScript = {
  name: "Jinx - Loose Cannon",
  abilities: [
    {
      id: "beginningDraw",
      kind: "triggered",
      trigger: { event: "phaseStarted", phase: "beginning", player: "you" },
      effect: {
        kind: "if",
        condition: { kind: "handSize", whose: "you", compare: { op: "lte", value: 1 } },
        then: { kind: "draw", amount: 1 },
      },
    },
  ],
};
