import type { CardScript } from "../schema";

/**
 * "When you conquer here, if you control 4 or fewer runes, you may pay
 * :rb_energy_1: to draw 1."
 */
export const PROTECTIVE_SANDS: CardScript = {
  name: "Protective Sands",
  abilities: [
    {
      id: "onConquerPayDrawWithFewRunes",
      kind: "triggered",
      trigger: {
        event: "scored",
        method: "conquer",
        player: "you",
        here: true,
        condition: {
          kind: "count",
          filter: { type: "rune", controller: "friendly" },
          compare: { op: "lte", value: 4 },
        },
      },
      optional: true,
      cost: { energy: 1 },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
