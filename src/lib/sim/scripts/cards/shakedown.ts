import type { CardScript } from "../schema";

/**
 * "[Reaction]. Choose an enemy unit. Deal 6 to it unless its controller has
 * you draw 2." The unit's controller chooses between letting you draw 2 and
 * letting the 6 damage happen.
 */
export const SHAKEDOWN: CardScript = {
  name: "Shakedown",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "chooseOption",
        options: ["Have them draw 2", "It takes 6 damage"],
        chooser: { controllerOf: { bound: "unit" } },
        bind: "choice",
      },
      {
        kind: "if",
        condition: { kind: "boundIs", bound: "choice", value: "Have them draw 2" },
        then: { kind: "draw", who: "you", amount: 2 },
        else: { kind: "deal", target: { bound: "unit" }, amount: 6 },
      },
    ],
  },
};
