import type { CardScript } from "../schema";

/**
 * "[Show Off] a card with Energy cost 7 or more. Play two 1 Might Recruit unit
 * tokens to your base. If you showed off, play four to your base instead."
 */
export const ROUSING_DISPLAY: CardScript = {
  name: "Rousing Display",
  abilities: [],
  keywords: [{ id: "showOff", showOff: { filter: { cost: { op: "gte", value: 7 } }, count: 1 } }],
  effect: {
    kind: "if",
    condition: { kind: "bound", bound: "showedOff" },
    then: { kind: "playToken", token: "Recruit", count: 4, location: "base" },
    else: { kind: "playToken", token: "Recruit", count: 2, location: "base" },
  },
};
