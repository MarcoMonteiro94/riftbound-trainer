import type { CardScript } from "../schema";

/**
 * "When you play me, you may kill a gear with Energy cost no more than [1].
 * If you do, play a Gold gear token exhausted."
 */
export const PICKPOCKET: CardScript = {
  name: "Pickpocket",
  abilities: [
    {
      id: "onPlayKillCheapGearForGold",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "gear", cost: { op: "lte", value: 1 } },
              count: { exact: 1 },
              bind: "gear",
            },
            { kind: "kill", target: { bound: "gear" } },
            {
              kind: "if",
              condition: { kind: "bound", bound: "gear" },
              then: {
                kind: "playToken",
                token: "Gold",
                count: 1,
                location: "base",
                exhausted: true,
              },
            },
          ],
        },
      },
    },
  ],
};
