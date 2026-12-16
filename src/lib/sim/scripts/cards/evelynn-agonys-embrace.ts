import type { CardScript } from "../schema";

/** "Once each turn, when you play a card from face down, draw 1. Then, if it's not your turn, discard 1." */
export const EVELYNN_AGONYS_EMBRACE: CardScript = {
  name: "Evelynn - Agony's Embrace",
  abilities: [
    {
      id: "onPlayFromFacedown",
      kind: "triggered",
      limit: { per: "turn", times: 1 },
      trigger: {
        event: "cardPlayed",
        player: "you",
        condition: { kind: "playOrigin", origin: "facedown" },
      },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "draw", amount: 1 },
          {
            kind: "if",
            condition: { kind: "turn", whose: "opponents" },
            then: { kind: "discard", amount: 1 },
          },
        ],
      },
    },
  ],
};
