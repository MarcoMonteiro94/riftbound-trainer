import type { CardScript } from "../schema";

/**
 * "[Disarm]. When I hold, if you control a facedown card here, score 1
 * point."
 */
export const EVELYNN_IN_CONTROL: CardScript = {
  name: "Evelynn - In Control",
  abilities: [
    {
      id: "onHoldScoreWithFacedown",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: {
        kind: "if",
        condition: {
          kind: "count",
          filter: { zone: "facedown", controller: "friendly", location: "here" },
          compare: { op: "gte", value: 1 },
        },
        then: { kind: "gainPoint", amount: 1 },
      },
    },
  ],
  keywords: [{ id: "disarm" }],
};
