import type { CardScript } from "../schema";

/**
 * "Choose an opponent. They reveal their hand and you choose a Mind card from
 * it. They recycle that card."
 */
export const DECREE_OF_STRENGTH: CardScript = {
  name: "Decree of Strength",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choosePlayer", among: "opponent", bind: "opp" },
      { kind: "revealHand", who: { boundPlayer: { bound: "opp" } }, bind: "hand" },
      {
        kind: "chooseFromHand",
        who: { boundPlayer: { bound: "opp" } },
        filter: { domain: "mind", in: { bound: "hand" } },
        count: { exact: 1 },
        bind: "chosen",
      },
      { kind: "recycle", target: { bound: "chosen" } },
    ],
  },
};
