import type { CardScript } from "../schema";

/** "\u005brany\u005d\u005brany\u005d: Draw 1. Each player may use this ability once on their turn (even if they don't control this battlefield)." */
export const BLACK_MARKET: CardScript = {
  name: "Black Market",
  abilities: [
    {
      id: "drawOncePerPlayer",
      kind: "activated",
      anyPlayer: true,
      limit: { per: "yourTurn", times: 1, perPlayer: true },
      cost: { power: ["A", "A"] },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
