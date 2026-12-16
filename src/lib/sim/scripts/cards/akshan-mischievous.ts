import type { CardScript } from "../schema";

/**
 * "[Weaponmaster]. You may pay [body][body] as an additional cost to play me.
 * When you play me, if you paid the additional cost, move an enemy gear to
 * your base. You control it until I leave the board. If it's an Equipment,
 * attach it to me."
 *
 * Control changes before the Move so the gear can enter this player's Base,
 * and the `whileSourceOnBoard` control effect gives it back when Akshan leaves.
 */
export const AKSHAN_MISCHIEVOUS: CardScript = {
  name: "Akshan - Mischievous",
  abilities: [
    {
      id: "onPlayPaidStealGear",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: { kind: "paidAdditional", id: "body" },
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            when: "resolution",
            filter: { type: "gear", controller: "enemy" },
            count: { exact: 1 },
            bind: "gear",
          },
          {
            kind: "if",
            condition: { kind: "bound", bound: "gear" },
            then: {
              kind: "sequence",
              steps: [
                {
                  kind: "gainControl",
                  target: { bound: "gear" },
                  duration: "whileSourceOnBoard",
                },
                { kind: "move", units: { bound: "gear" }, to: "base" },
                {
                  kind: "if",
                  condition: {
                    kind: "count",
                    filter: { in: { bound: "gear" }, tags: ["Equipment"] },
                    compare: { op: "gte", value: 1 },
                  },
                  then: { kind: "attach", card: { bound: "gear" }, to: "self" },
                },
              ],
            },
          },
        ],
      },
    },
  ],
  keywords: [{ id: "weaponmaster" }],
  additionalCosts: [{ id: "body", optional: true, cost: { power: ["body", "body"] } }],
};
