import type { CardScript } from "../schema";

/**
 * "At the start of your Beginning Phase, if you control a facedown card at a
 * battlefield, draw 1." A card in a Facedown Zone is always at a battlefield
 * (811.1.a), so the filter only needs the zone and controller.
 */
export const MUSHROOM_POUCH: CardScript = {
  name: "Mushroom Pouch",
  abilities: [
    {
      id: "beginningDrawWithFacedown",
      kind: "triggered",
      trigger: {
        event: "phaseStarted",
        phase: "beginning",
        player: "you",
        condition: {
          kind: "count",
          filter: { zone: "facedown", controller: "friendly" },
          compare: { op: "gte", value: 1 },
        },
      },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
