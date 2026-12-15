import type { CardScript } from "../schema";

/**
 * "When you play a card on an opponent's turn, play a 1 :rb_might: Recruit
 * unit token to your base." Tokens are played but are not cards (420.4.a), so
 * the Recruit it creates does not trigger it again.
 */
export const VIKTOR_INNOVATOR: CardScript = {
  name: "Viktor - Innovator",
  abilities: [
    {
      id: "onCardPlayedOpponentTurn",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { token: false },
        condition: { kind: "turn", whose: "opponents" },
      },
      effect: { kind: "playToken", token: "Recruit", count: 1, location: "base" },
    },
  ],
};
