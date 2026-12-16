import type { CardScript } from "../schema";

/**
 * "When you play this or at the start of your Beginning Phase, [Burn 1]. When
 * you burn a unit this way, do this: Give a friendly unit +:rb_might: equal to
 * the burned card's Might this turn."
 */
export const FORGOTTEN_RELIC: CardScript = {
  name: "Forgotten Relic",
  abilities: [
    {
      id: "onPlayBurnAndPump",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "burn", amount: 1, bind: "burned" },
          {
            kind: "if",
            condition: {
              kind: "count",
              filter: { zone: "trash", type: "unit", in: { bound: "burned" } },
              compare: { op: "gte", value: 1 },
            },
            then: {
              kind: "doThis",
              step: {
                kind: "sequence",
                steps: [
                  {
                    kind: "choose",
                    filter: { type: "unit", controller: "friendly" },
                    count: { exact: 1 },
                    bind: "unit",
                  },
                  {
                    kind: "giveMight",
                    target: { bound: "unit" },
                    amount: { mightOf: { bound: "burned" } },
                    duration: "thisTurn",
                  },
                ],
              },
            },
          },
        ],
      },
    },
    {
      id: "onBeginningBurnAndPump",
      kind: "triggered",
      trigger: { event: "phaseStarted", phase: "beginning", player: "you" },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "burn", amount: 1, bind: "burned" },
          {
            kind: "if",
            condition: {
              kind: "count",
              filter: { zone: "trash", type: "unit", in: { bound: "burned" } },
              compare: { op: "gte", value: 1 },
            },
            then: {
              kind: "doThis",
              step: {
                kind: "sequence",
                steps: [
                  {
                    kind: "choose",
                    filter: { type: "unit", controller: "friendly" },
                    count: { exact: 1 },
                    bind: "unit",
                  },
                  {
                    kind: "giveMight",
                    target: { bound: "unit" },
                    amount: { mightOf: { bound: "burned" } },
                    duration: "thisTurn",
                  },
                ],
              },
            },
          },
        ],
      },
    },
  ],
};
