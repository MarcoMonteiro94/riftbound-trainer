import type { CardScript } from "../schema";

/**
 * "[Deploy]. When you play this, you may pay [body] to ready a unit here.
 * Friendly units here have [Ganking]."
 */
export const PORTABLE_PORTAL: CardScript = {
  name: "Portable Portal",
  abilities: [
    {
      id: "onPlayMayPayReadyUnitHere",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "if",
        condition: {
          kind: "countAtLocation",
          filter: { type: "unit", controller: "friendly" },
          compare: { op: "gte", value: 1 },
        },
        then: {
          kind: "may",
          step: {
            kind: "payToDo",
            cost: { power: ["body"] },
            step: {
              kind: "sequence",
              steps: [
                {
                  kind: "choose",
                  filter: { type: "unit", controller: "friendly", location: "here" },
                  count: { exact: 1 },
                  bind: "unit",
                },
                { kind: "ready", target: { bound: "unit" } },
              ],
            },
          },
        },
      },
    },
    {
      id: "friendlyUnitsHereGanking",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", location: "here" },
          op: { kind: "grantKeyword", keyword: { id: "ganking" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "deploy" }],
};
