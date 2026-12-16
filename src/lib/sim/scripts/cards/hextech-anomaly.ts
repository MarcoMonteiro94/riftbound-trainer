import type { CardScript } from "../schema";

/**
 * ":rb_exhaust:: [Reaction] — Pay any amount of :rb_rune_rainbow: to [Add]
 * that much Energy."
 */
export const HEXTECH_ANOMALY: CardScript = {
  name: "Hextech Anomaly",
  abilities: [
    {
      id: "payAnyPowerForEnergy",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { exhaustSelf: true },
      effect: {
        kind: "payToDo",
        cost: { payAny: { of: "power", bind: "paid" } },
        step: { kind: "add", energy: { bound: "paid" } },
      },
    },
  ],
};
