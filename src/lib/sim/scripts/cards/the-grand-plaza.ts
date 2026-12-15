import type { CardScript } from "../schema";

/** "When you hold here, if you have 7+ units here, you win the game." */
export const THE_GRAND_PLAZA: CardScript = {
  name: "The Grand Plaza",
  abilities: [
    {
      id: "holdWin",
      kind: "triggered",
      trigger: {
        event: "scored",
        method: "hold",
        player: "you",
        here: true,
        condition: {
          kind: "count",
          filter: { type: "unit", controller: "friendly", location: "here" },
          compare: { op: "gte", value: 7 },
        },
      },
      effect: { kind: "winTheGame" },
    },
  ],
};
