import type { CardScript } from "../schema";

/**
 * "[Hidden]. [Action]. You may play a unit from hand to a battlefield you
 * control, reducing its cost by [3]."
 */
export const HERE_TO_HELP: CardScript = {
  name: "Here to Help",
  abilities: [],
  keywords: [{ id: "hidden" }],
  effect: {
    kind: "may",
    step: {
      kind: "playCardFrom",
      from: "hand",
      filter: { type: "unit" },
      cost: { discount: { component: "energy", amount: 3 } },
      location: { kind: "battlefield", controller: "friendly" },
    },
  },
};
