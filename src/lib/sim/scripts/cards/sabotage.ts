import type { CardScript } from "../schema";

/** "Choose an opponent. They reveal their hand. Choose a non-unit card from it, and recycle that card." */
export const SABOTAGE: CardScript = {
  name: "Sabotage",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choosePlayer", among: "opponent", bind: "opp" },
      { kind: "revealHand", who: { boundPlayer: { bound: "opp" } }, bind: "hand" },
      {
        kind: "chooseFromHand",
        who: { boundPlayer: { bound: "opp" } },
        filter: { not: { type: "unit" }, in: { bound: "hand" } },
        count: { exact: 1 },
        bind: "chosen",
      },
      { kind: "recycle", target: { bound: "chosen" } },
    ],
  },
};
