import type { CardScript } from "../schema";

/** "[Reaction]. Deal 1 to all units at battlefields." */
export const FLURRY_OF_BLADES: CardScript = {
  name: "Flurry of Blades",
  abilities: [],
  effect: {
    kind: "deal",
    target: { type: "unit", location: "battlefield" },
    amount: 1,
  },
};
