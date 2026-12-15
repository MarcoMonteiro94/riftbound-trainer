import type { CardScript } from "../schema";

/**
 * "When you conquer here with one or more [Mighty] units, you may pay [1] to
 * draw 1."
 */
export const SUNKEN_TEMPLE: CardScript = {
  name: "Sunken Temple",
  abilities: [
    {
      id: "onConquerMightyPayDraw",
      kind: "triggered",
      trigger: {
        event: "scored",
        method: "conquer",
        player: "you",
        here: true,
        condition: {
          kind: "count",
          filter: {
            type: "unit",
            controller: "friendly",
            location: "battlefield",
            atEventBattlefield: true,
            mighty: true,
          },
          compare: { op: "gte", value: 1 },
        },
      },
      optional: true,
      cost: { energy: 1 },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
