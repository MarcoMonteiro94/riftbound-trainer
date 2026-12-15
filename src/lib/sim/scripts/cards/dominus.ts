import type { CardScript } from "../schema";

/**
 * "[Action]. This turn, double a unit's Might and give it
 * \":rb_rune_rainbow::rb_rune_rainbow:: Ready me.\""
 *
 * The granted activated ability is a Delayed Passive this turn on the bound
 * unit; the double is a `modifyMight` snapshot for the same turn (433).
 */
export const DOMINUS: CardScript = {
  name: "Dominus",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "double", attribute: "might", target: { bound: "unit" }, duration: "thisTurn" },
      {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn" },
          ability: {
            id: "dominusReadyGrant",
            kind: "passive",
            effects: [
              {
                affects: { bound: "unit" },
                op: {
                  kind: "grantAbility",
                  ability: {
                    id: "readyMe",
                    kind: "activated",
                    cost: { power: ["A", "A"] },
                    effect: { kind: "ready", target: "self" },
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
