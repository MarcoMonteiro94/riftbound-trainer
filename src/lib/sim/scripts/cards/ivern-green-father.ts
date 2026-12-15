import type { CardScript } from "../schema";

/**
 * "When you conquer or hold, you may exhaust me to replace that battlefield
 * with a Brush battlefield token."
 */
export const IVERN_GREEN_FATHER: CardScript = {
  name: "Ivern - Green Father",
  abilities: [
    {
      id: "onConquerBrush",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you" },
      optional: true,
      cost: { exhaustSelf: true },
      effect: { kind: "replaceBattlefield", token: "Brush" },
    },
    {
      id: "onHoldBrush",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", player: "you" },
      optional: true,
      cost: { exhaustSelf: true },
      effect: { kind: "replaceBattlefield", token: "Brush" },
    },
  ],
};
