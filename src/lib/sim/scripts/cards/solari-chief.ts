import type { CardScript } from "../schema";

/**
 * "When you play me, choose an enemy unit. If it is stunned, kill it.
 * Otherwise, stun it."
 */
export const SOLARI_CHIEF: CardScript = {
  name: "Solari Chief",
  abilities: [
    {
      id: "onPlayKillStunnedOrStun",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy" },
            count: { exact: 1 },
            bind: "unit",
          },
          {
            kind: "if",
            condition: {
              kind: "count",
              filter: { type: "unit", in: { bound: "unit" }, stunned: true },
              compare: { op: "gte", value: 1 },
            },
            then: { kind: "kill", target: { bound: "unit" } },
            else: { kind: "stun", target: { bound: "unit" } },
          },
        ],
      },
    },
  ],
};
