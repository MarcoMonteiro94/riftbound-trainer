import type { CardScript } from "../schema";

/**
 * "[order]: Ready me and give me +1 Might this turn. Use only if you've chosen
 * an enemy unit this turn and only once each turn."
 */
export const HUNGRY_WOLF: CardScript = {
  name: "Hungry Wolf",
  abilities: [
    {
      id: "readyAndBuffAfterChoosingEnemy",
      kind: "activated",
      cost: { power: ["order"] },
      limit: { per: "turn", times: 1 },
      condition: {
        kind: "chosenCount",
        whose: "you",
        target: { type: "unit", controller: "enemy" },
        compare: { op: "gte", value: 1 },
      },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "ready", target: "self" },
          { kind: "giveMight", target: "self", amount: 1, duration: "thisTurn" },
        ],
      },
    },
  ],
};
