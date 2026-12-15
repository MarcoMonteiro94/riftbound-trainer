import type { CardScript } from "../schema";

/**
 * "Give a unit +6 :rb_might: this turn.
 * [Flow] :rb_energy_4: (You may play this from your trash for its Flow cost. Then banish it.)"
 */
export const ONSLAUGHT: CardScript = {
  name: "Onslaught",
  abilities: [],
  keywords: [{ id: "flow", value: { energy: 4 } }],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "giveMight", target: { bound: "unit" }, amount: 6, duration: "thisTurn" },
    ],
  },
};
