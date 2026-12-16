import type { CardScript } from "../schema";

/**
 * "[Shield 2]. When you play me, you may kill a gear with Energy cost 4 or
 * less."
 */
export const STALWART_GOATHERD: CardScript = {
  name: "Stalwart Goatherd",
  abilities: [
    {
      id: "onPlayMayKillCheapGear",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "gear", cost: { op: "lte", value: 4 } },
              count: { exact: 1 },
              bind: "gear",
            },
            { kind: "kill", target: { bound: "gear" } },
          ],
        },
      },
    },
  ],
  keywords: [{ id: "shield", value: 2 }],
};
