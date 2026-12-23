import type { CardScript } from "../schema";

/**
 * "[Action]. Move a friendly unit. You may attach up to one Equipment with the
 * same controller to it. This turn, that unit has \"When I conquer, you may move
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
      // "Up to one" is chosen as it is played (355.5); none is the "may not".
      {
        kind: "choose",
        filter: { type: "gear", tags: ["Equipment"], sameControllerAs: { bound: "unit" } },
        count: { upTo: 1 },
        bind: "equipment",
      },
      { kind: "attach", card: { bound: "equipment" }, to: { bound: "unit" } },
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
