import type { CardScript } from "../schema";

/**
 * "When you play a spell on an opponent's turn, you may exhaust me to play a
 * Gold gear token exhausted."
 */
export const CHEMTECH_CASK: CardScript = {
  name: "Chemtech Cask",
  abilities: [
    {
      id: "onSpellOpponentTurnPlayGold",
      kind: "triggered",
      optional: true,
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { type: "spell", controller: "friendly" },
        condition: { kind: "turn", whose: "opponents" },
      },
      cost: { exhaustSelf: true },
      effect: { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
    },
  ],
};
