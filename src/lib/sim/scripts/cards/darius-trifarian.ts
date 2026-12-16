import type { CardScript } from "../schema";

/** "When you play your second card in a turn, give me +2 :rb_might: this turn and ready me." */
export const DARIUS_TRIFARIAN: CardScript = {
  name: "Darius - Trifarian",
  abilities: [
    {
      id: "secondCardBuffReady",
      kind: "triggered",
      trigger: { event: "cardPlayed", player: "you", nth: 2 },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
          { kind: "ready", target: "self" },
        ],
      },
    },
  ],
};
