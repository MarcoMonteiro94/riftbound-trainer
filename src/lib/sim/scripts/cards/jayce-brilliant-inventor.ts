import type { CardScript } from "../schema";

const readySomethingElse = {
  kind: "sequence" as const,
  steps: [
    {
      kind: "choose" as const,
      filter: { exhausted: true, not: { self: true } },
      count: { exact: 1 },
      bind: "other",
    },
    { kind: "ready" as const, target: { bound: "other" } },
  ],
};

/**
 * "When you play me or the first time you play a non-token gear each turn, you
 * may ready something besides me that's exhausted."
 */
export const JAYCE_BRILLIANT_INVENTOR: CardScript = {
  name: "Jayce - Brilliant Inventor",
  abilities: [
    {
      id: "onPlayReadySomethingElse",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      optional: true,
      effect: readySomethingElse,
    },
    {
      id: "firstGearReadySomethingElse",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { type: "gear", token: false },
        first: true,
      },
      optional: true,
      effect: readySomethingElse,
    },
  ],
};
