import type { CardScript } from "../schema";

/**
 * "[Action]. Move a friendly unit. You may attach an Equipment with the same
 * controller to it. This turn, that unit has \"When I conquer, you may move
 * me to my base.\""
 */
export const RELENTLESS_PURSUIT: CardScript = {
  name: "Relentless Pursuit",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "move", units: { bound: "unit" }, to: "chosen" },
      {
        kind: "if",
        condition: {
          kind: "count",
          filter: {
            type: "gear",
            tags: ["Equipment"],
            sameControllerAs: { bound: "unit" },
          },
          compare: { op: "gte", value: 1 },
        },
        then: {
          kind: "may",
          step: {
            kind: "sequence",
            steps: [
              {
                kind: "choose",
                filter: {
                  type: "gear",
                  tags: ["Equipment"],
                  sameControllerAs: { bound: "unit" },
                },
                count: { exact: 1 },
                when: "resolution",
                bind: "equipment",
              },
              { kind: "attach", card: { bound: "equipment" }, to: { bound: "unit" } },
            ],
          },
        },
      },
      {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn" },
          ability: {
            id: "grantConquerMoveBase",
            kind: "passive",
            effects: [
              {
                affects: { bound: "unit" },
                op: {
                  kind: "grantAbility",
                  ability: {
                    id: "conquerMoveBase",
                    kind: "triggered",
                    trigger: { event: "scored", method: "conquer", filter: { self: true } },
                    effect: {
                      kind: "may",
                      step: { kind: "move", units: "self", to: "base" },
                    },
                  },
                },
                duration: "thisTurn",
              },
            ],
          },
        },
      },
    ],
  },
};
