import type { CardScript } from "../schema";

/**
 * "This enters exhausted. Kill this, :rb_energy_1:, :rb_exhaust:: [Predict 2],
 * then draw 1. Gain 1 XP."
 */
export const SCRYERS_BLOOM: CardScript = {
  name: "Scryer's Bloom",
  abilities: [
    {
      id: "enterExhausted",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: true }],
    },
    {
      id: "killPredictDrawXp",
      kind: "activated",
      cost: { energy: 1, exhaustSelf: true, killSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "predict", amount: 2 },
          { kind: "draw", amount: 1 },
          { kind: "gainXp", amount: 1 },
        ],
      },
    },
  ],
};
