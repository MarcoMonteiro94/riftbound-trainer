import type { CardScript } from "../schema";

/**
 * "[Burn 3]. Play a 0 :rb_might: Shadow Clone unit token.
 * [Flow] :rb_energy_1::rb_rune_rainbow::rb_rune_rainbow:"
 */
export const DEATH_MARK: CardScript = {
  name: "Death Mark",
  abilities: [],
  keywords: [{ id: "flow", value: { energy: 1, power: ["A", "A"] } }],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "burn", amount: 3 },
      { kind: "playToken", token: "Shadow Clone", count: 1, location: "chosen" },
    ],
  },
};
