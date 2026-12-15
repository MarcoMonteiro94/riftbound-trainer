import type { CardScript } from "../schema";

/**
 * "[Repeat] — Discard 1. Give a unit [Assault 4] this turn." The Repeat cost
 * is a non-pool additional cost paid when the spell is played; each paid
 * Repeat executes the instructions again.
 */
export const SQUARE_UP: CardScript = {
  name: "Square Up",
  abilities: [],
  keywords: [{ id: "repeat", value: { discard: { count: 1 } } }],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      {
        kind: "grantKeyword",
        target: { bound: "unit" },
        keyword: "assault",
        value: 4,
        duration: "thisTurn",
      },
    ],
  },
};
