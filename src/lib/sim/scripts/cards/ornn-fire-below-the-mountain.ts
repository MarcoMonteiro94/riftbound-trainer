import type { CardScript } from "../schema";

/**
 * ":rb_exhaust:: [Reaction] — [Add] :rb_rune_rainbow:. Use only to play gear
 * or use gear abilities."
 */
export const ORNN_FIRE_BELOW_THE_MOUNTAIN: CardScript = {
  name: "Ornn - Fire Below the Mountain",
  abilities: [
    {
      id: "addRainbowForGear",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { exhaustSelf: true },
      effect: { kind: "add", universal: 1, spendOnly: "gearOrGearAbilities" },
    },
  ],
};
