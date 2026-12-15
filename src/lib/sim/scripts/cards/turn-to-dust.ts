import type { CardScript } from "../schema";

/** "Give a gear [Temporary]." */
export const TURN_TO_DUST: CardScript = {
  name: "Turn to Dust",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "gear" }, count: { exact: 1 }, bind: "gear" },
      { kind: "grantKeyword", target: { bound: "gear" }, keyword: "temporary" },
    ],
  },
};
