import type { CardScript } from "../schema";

/**
 * ":rb_exhaust:: [Reaction] — Pay any amount of Energy to [Add] that much
 * :rb_rune_rainbow:."
 */
export const ANCIENT_HENGE: CardScript = {
  name: "Ancient Henge",
  abilities: [
    {
      id: "payAnyEnergyForRainbow",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { exhaustSelf: true },
      effect: {
        kind: "payToDo",
        cost: { payAny: { of: "energy", bind: "paid" } },
        step: { kind: "add", universal: { bound: "paid" } },
      },
    },
  ],
};
