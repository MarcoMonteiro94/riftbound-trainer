import type { CardScript } from "../schema";

/**
 * "When you conquer, if you have 4+ units at that battlefield, draw 2." The condition is read
 * right after the Score (383.2.a.1) and names the conquered battlefield, not a "here".
 */
export const GAREN_MIGHT_OF_DEMACIA: CardScript = {
  name: "Garen - Might of Demacia",
  abilities: [
    {
      id: "onConquerDraw",
      kind: "triggered",
      trigger: {
        event: "scored",
        method: "conquer",
        player: "you",
        condition: {
          kind: "count",
          filter: {
            type: "unit",
            controller: "friendly",
            location: "battlefield",
            atEventBattlefield: true,
          },
          compare: { op: "gte", value: 4 },
        },
      },
      effect: { kind: "draw", amount: 2 },
    },
  ],
};
