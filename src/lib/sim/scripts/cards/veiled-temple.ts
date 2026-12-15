import type { CardScript } from "../schema";

/**
 * "When you conquer here, you may ready a friendly gear. If it's an Equipment,
 * you may detach it."
 */
export const VEILED_TEMPLE: CardScript = {
  name: "Veiled Temple",
  abilities: [
    {
      id: "onConquerReadyGearDetachEquipment",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "gear", controller: "friendly" },
              count: { exact: 1 },
              bind: "gear",
            },
            { kind: "ready", target: { bound: "gear" } },
            {
              kind: "if",
              condition: {
                kind: "count",
                filter: { in: { bound: "gear" }, tags: ["Equipment"] },
                compare: { op: "gte", value: 1 },
              },
              then: { kind: "may", step: { kind: "detach", card: { bound: "gear" } } },
            },
          ],
        },
      },
    },
  ],
};
