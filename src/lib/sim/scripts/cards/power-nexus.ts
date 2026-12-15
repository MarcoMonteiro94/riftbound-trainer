import type { CardScript } from "../schema";

/** "When you hold here, you may pay [A][A][A][A] to score 1 point." */
export const POWER_NEXUS: CardScript = {
  name: "Power Nexus",
  abilities: [
    {
      id: "onHoldPayForPoint",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", player: "you", here: true },
      optional: true,
      cost: { power: ["A", "A", "A", "A"] },
      effect: { kind: "gainPoint", amount: 1 },
    },
  ],
};
