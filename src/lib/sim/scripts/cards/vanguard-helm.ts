import type { CardScript } from "../schema";

/** "When a buffed friendly unit dies, buff another friendly unit." */
export const VANGUARD_HELM: CardScript = {
  name: "Vanguard Helm",
  abilities: [
    {
      id: "onBuffedFriendlyDeathBuffAnother",
      kind: "triggered",
      trigger: {
        event: "unitKilled",
        filter: { type: "unit", controller: "friendly", buffed: true },
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "buff", target: { bound: "unit" } },
        ],
      },
    },
  ],
};
