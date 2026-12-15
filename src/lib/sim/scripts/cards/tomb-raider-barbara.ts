import type { CardScript } from "../schema";

/**
 * "When you play me, if you control 7 or more runes, choose an enemy gear. If
 * it's [Empowered], disempower it. Otherwise, kill it."
 */
export const TOMB_RAIDER_BARBARA: CardScript = {
  name: "Tomb-Raider Barbara",
  abilities: [
    {
      id: "onPlayDisempowerOrKillGear",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: {
          kind: "count",
          filter: { type: "rune", controller: "friendly" },
          compare: { op: "gte", value: 7 },
        },
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "gear", controller: "enemy" },
            count: { exact: 1 },
            bind: "gear",
          },
          {
            kind: "if",
            condition: { kind: "boundEmpowered", bound: "gear" },
            then: { kind: "disempower", target: { bound: "gear" } },
            else: { kind: "kill", target: { bound: "gear" } },
          },
        ],
      },
    },
  ],
};
