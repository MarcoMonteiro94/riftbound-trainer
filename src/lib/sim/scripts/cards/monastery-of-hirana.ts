import type { CardScript } from "../schema";

/**
 * "When you conquer here, you may spend a buff to draw 1."
 * The buff is an optional Triggered Ability cost (383.3.a–b): the engine lets
 * the controller pick which buffed unit to spend when several match.
 */
export const MONASTERY_OF_HIRANA: CardScript = {
  name: "Monastery of Hirana",
  abilities: [
    {
      id: "onConquerSpendBuffDraw",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      optional: true,
      cost: { spendBuff: { filter: { type: "unit", controller: "friendly" } } },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
