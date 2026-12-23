import type { CardScript } from "../schema";

/**
 * "Choose a unit. Play a ready Reflection unit token to your base. Then do
 * this: It becomes a copy of that unit. Give it [Temporary]." (errata, #1405).
 * The copy is a Reflexive Trigger (388), once the token is on the board.
 */
export const MIRROR_IMAGE: CardScript = {
  name: "Mirror Image",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      {
        kind: "playToken",
        token: "Reflection",
        count: 1,
        location: "base",
        exhausted: false,
        keywords: [{ id: "temporary" }],
        bind: "token",
      },
      {
        kind: "doThis",
        step: { kind: "copyTraits", target: { bound: "token" }, from: { bound: "unit" } },
      },
    ],
  },
};
