import type { CardScript } from "../schema";

/** "When you play a card from face down, play a Gold gear token exhausted." */
export const BLACK_MARKET_BROKER: CardScript = {
  name: "Black Market Broker",
  abilities: [
    {
      id: "onPlayFromFacedownGold",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "you",
        condition: { kind: "playOrigin", origin: "facedown" },
      },
      effect: { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
    },
  ],
};
