import type { CardScript } from "../schema";

/** "When you or an ally hold, you may exhaust me to draw 1." */
export const VEX_GLOOMIST: CardScript = {
  name: "Vex - Gloomist",
  abilities: [
    {
      id: "onHoldMayExhaustDraw",
      kind: "triggered",
      optional: true,
      cost: { exhaustSelf: true },
      trigger: { event: "scored", method: "hold", player: "you" },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
