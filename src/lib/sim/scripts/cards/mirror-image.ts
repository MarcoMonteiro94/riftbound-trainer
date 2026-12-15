import type { CardScript } from "../schema";

/**
 * "Choose a unit. Play a ready Reflection unit token to your base. It becomes
 * a copy of that unit. Give it [Temporary]." The copy and the ready entrance
 * ride on the `playToken` step (`copyFrom`, `exhausted: false`).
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
        copyFrom: { bound: "unit" },
        keywords: [{ id: "temporary" }],
      },
    ],
  },
};
