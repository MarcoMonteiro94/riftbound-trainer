import type { CardScript } from "../schema";

/** "When one or more friendly units die, [Buff] a friendly unit." */
export const DEMACIAN_ILLUMINATORS: CardScript = {
  name: "Demacian Illuminators",
  abilities: [
    {
      id: "onFriendlyUnitsDieBuff",
      kind: "triggered",
      trigger: {
        event: "unitKilled",
        filter: { type: "unit", controller: "friendly" },
        batch: true,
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
