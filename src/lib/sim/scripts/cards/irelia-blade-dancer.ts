import type { CardScript } from "../schema";

/**
 * "When you choose a friendly unit, you may exhaust me and pay [rainbow] to
 * ready it. / When you conquer, you may pay [1] to ready me."
 */
export const IRELIA_BLADE_DANCER: CardScript = {
  name: "Irelia - Blade Dancer",
  abilities: [
    {
      id: "onChooseFriendlyUnitReadyIt",
      kind: "triggered",
      printedLine: 0,
      trigger: {
        event: "targeted",
        player: "you",
        filter: { type: "unit", controller: "friendly" },
      },
      optional: true,
      cost: { exhaustSelf: true, power: ["A"] },
      effect: { kind: "ready", target: { bound: "it" } },
    },
    {
      id: "onConquerMayReady",
      kind: "triggered",
      printedLine: 1,
      trigger: { event: "scored", method: "conquer", player: "you" },
      optional: true,
      cost: { energy: 1 },
      effect: { kind: "ready", target: "self" },
    },
  ],
};
