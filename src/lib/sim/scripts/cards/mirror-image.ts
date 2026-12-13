import type { CardScript } from "../schema";

export const MIRROR_IMAGE: CardScript = {
  name: "Mirror Image",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "model" },
      {
        kind: "playToken",
        token: "Reflection",
        count: 1,
        location: "base",
        exhausted: false,
        copyFrom: { bound: "model" },
        keywords: [{ id: "temporary" }],
      },
    ],
  },
};
