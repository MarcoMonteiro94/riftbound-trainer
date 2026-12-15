import type { CardScript } from "../schema";

/** "Give a unit at a battlefield or a gear [Temporary]." */
export const FADING_MEMORIES: CardScript = {
  name: "Fading Memories",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: {
          anyOf: [{ type: "unit", location: "battlefield" }, { type: "gear" }],
        },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "grantKeyword", target: { bound: "target" }, keyword: "temporary" },
    ],
  },
};
