import type { CardScript } from "../schema";

/**
 * "[Shield 3]. [Tank]. When an opponent moves to a battlefield other than mine,
 * draw 1. (Bases are not battlefield.)"
 */
export const VOLIBEAR_IMPOSING: CardScript = {
  name: "Volibear - Imposing",
  abilities: [
    {
      id: "onOpponentMoveElsewhereDraw",
      kind: "triggered",
      trigger: {
        event: "unitMoved",
        player: "opponent",
        destination: { type: "battlefield", not: { controller: "friendly" } },
      },
      effect: { kind: "draw", amount: 1 },
    },
  ],
  keywords: [{ id: "shield", value: 3 }, { id: "tank" }],
};
