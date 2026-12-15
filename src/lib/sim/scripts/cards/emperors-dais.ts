import type { CardScript } from "../schema";

/**
 * "When you conquer here, you may pay [1] and return a unit you control here
 * to its owner's hand. If you do, play a 2 Might Sand Soldier unit token here."
 */
export const EMPERORS_DAIS: CardScript = {
  name: "Emperor's Dais",
  abilities: [
    {
      id: "onConquerReturnForSandSoldier",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "payToDo",
            cost: { energy: 1 },
            step: {
              kind: "sequence",
              steps: [
                {
                  kind: "choose",
                  filter: { type: "unit", controller: "friendly", location: "here" },
                  count: { exact: 1 },
                  bind: "unit",
                },
                { kind: "returnToHand", target: { bound: "unit" } },
              ],
            },
          },
          {
            kind: "ifYouDid",
            then: {
              kind: "playToken",
              token: "Sand Soldier",
              count: 1,
              location: "here",
            },
          },
        ],
      },
    },
  ],
};
