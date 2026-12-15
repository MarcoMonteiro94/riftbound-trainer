import type { CardScript } from "../schema";

/**
 * "When you choose a friendly unit, you may pay :rb_energy_1: and exhaust this
 * to draw 1." The optional cost is the Triggered Ability's base cost
 * (383.3.a–b).
 */
export const SPIRIT_WHEEL: CardScript = {
  name: "Spirit Wheel",
  abilities: [
    {
      id: "onChooseFriendlyPayDraw",
      kind: "triggered",
      trigger: {
        event: "targeted",
        player: "you",
        filter: { type: "unit", controller: "friendly" },
      },
      optional: true,
      cost: { energy: 1, exhaustSelf: true },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
