import type { CardScript } from "../schema";

/**
 * "[Reaction]. As an additional cost to play this, kill a friendly unit. Play a
 * unit from your trash that costs no more Energy and no more Power than the
 * killed unit, ignoring its cost."
 */
export const HEEDLESS_RESURRECTION: CardScript = {
  name: "Heedless Resurrection",
  abilities: [],
  additionalCosts: [
    {
      id: "kill",
      cost: { kill: { filter: { type: "unit", controller: "friendly" } } },
      bind: "killed",
    },
  ],
  effect: {
    kind: "playCardFrom",
    from: "trash",
    filter: {
      type: "unit",
      costAtMostBound: { bound: "killed" },
      powerCostAtMostBound: { bound: "killed" },
    },
    cost: { ignore: { all: true } },
  },
};
