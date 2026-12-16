import type { CardScript } from "../schema";

/**
 * "[Hidden]. [Action]. [Stun] a unit. If you played this from your hand, draw 1."
 * [Hidden] is a prerequisite keyword; [Action] comes from the printed card.
 */
export const BACK_OFF: CardScript = {
  name: "Back Off",
  abilities: [],
  keywords: [{ id: "hidden" }],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "stun", target: { bound: "unit" } },
      {
        kind: "if",
        condition: { kind: "playOrigin", origin: "hand" },
        then: { kind: "draw", amount: 1 },
      },
    ],
  },
};
