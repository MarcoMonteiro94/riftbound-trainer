import type { CardScript } from "../schema";

/**
 * "[Reaction] (Play any time, even before spells and abilities resolve.)
 * Choose a unit and an Equipment with the same controller. Attach that
 * Equipment to that unit or detach that Equipment from that unit. Draw 1."
 */
export const ANGLE_SHOT: CardScript = {
  name: "Angle Shot",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "chooseMode",
        count: 1,
        modes: [
          {
            kind: "sequence",
            steps: [
              {
                kind: "choose",
                filter: { type: "unit" },
                count: { exact: 1 },
                bind: "unit",
              },
              {
                kind: "choose",
                filter: {
                  type: "gear",
                  tags: ["Equipment"],
                  sameControllerAs: { bound: "unit" },
                },
                count: { exact: 1 },
                bind: "equipment",
              },
              { kind: "attach", card: { bound: "equipment" }, to: { bound: "unit" } },
            ],
          },
          {
            kind: "sequence",
            steps: [
              {
                kind: "choose",
                filter: { type: "unit" },
                count: { exact: 1 },
                bind: "unit",
              },
              {
                kind: "choose",
                filter: {
                  type: "gear",
                  tags: ["Equipment"],
                  sameControllerAs: { bound: "unit" },
                },
                count: { exact: 1 },
                bind: "equipment",
              },
              { kind: "detach", card: { bound: "equipment" } },
            ],
          },
        ],
      },
      { kind: "draw", amount: 1 },
    ],
  },
};
