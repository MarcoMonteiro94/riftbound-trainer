import type { CardScript } from "../schema";

/** "When you play me, if you control two or more gear, ready me." */
export const DROPBOARDER: CardScript = {
  name: "Dropboarder",
  abilities: [
    {
      id: "onPlayReadyWithTwoGear",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: {
          kind: "count",
          filter: { type: "gear", controller: "friendly" },
          compare: { op: "gte", value: 2 },
        },
      },
      effect: { kind: "ready", target: "self" },
    },
  ],
};
