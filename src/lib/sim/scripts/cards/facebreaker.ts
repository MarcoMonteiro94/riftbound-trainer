import type { CardScript } from "../schema";

/**
 * "[Hidden]. [Action]. Stun a friendly unit and an enemy unit at the same battlefield."
 * The battlefield is the first target: both chosen units must be there.
 */
export const FACEBREAKER: CardScript = {
  name: "Facebreaker",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "battlefield" }, count: { exact: 1 }, bind: "field" },
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly", at: { bound: "field" } },
        count: { exact: 1 },
        bind: "friendly",
      },
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy", at: { bound: "field" } },
        count: { exact: 1 },
        bind: "enemy",
      },
      { kind: "stun", target: { bound: "friendly" } },
      { kind: "stun", target: { bound: "enemy" } },
    ],
  },
  keywords: [{ id: "hidden" }],
};
