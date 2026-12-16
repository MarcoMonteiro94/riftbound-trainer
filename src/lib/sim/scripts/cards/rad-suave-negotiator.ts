import type { CardScript } from "../schema";

/** "When you play me, choose an opponent. You and that player each draw 1." */
export const SUAVE_NEGOTIATOR: CardScript = {
  name: "Suave Negotiator",
  abilities: [
    {
      id: "onPlayBothDraw",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choosePlayer", among: "opponent", bind: "opp" },
          { kind: "draw", who: "you", amount: 1 },
          { kind: "draw", who: { boundPlayer: { bound: "opp" } }, amount: 1 },
        ],
      },
    },
  ],
};
