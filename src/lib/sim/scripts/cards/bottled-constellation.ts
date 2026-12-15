import type { CardScript } from "../schema";

/**
 * "At the start of your Main Phase, you may kill 3 other friendly units and/or
 * gear to score 1 point."
 */
export const BOTTLED_CONSTELLATION: CardScript = {
  name: "Bottled Constellation",
  abilities: [
    {
      id: "startMainMayKillThreeScore",
      kind: "triggered",
      trigger: { event: "phaseStarted", phase: "main", player: "you" },
      optional: true,
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: {
              type: ["unit", "gear"],
              controller: "friendly",
              self: false,
            },
            count: { exact: 3 },
            bind: "sacrifices",
          },
          { kind: "kill", target: { bound: "sacrifices" } },
          { kind: "gainPoint", amount: 1 },
        ],
      },
    },
  ],
};
