import type { CardScript } from "../schema";

/** "When you discard one or more cards, ready me and give me +1 Might this turn." */
export const JINX_REBEL: CardScript = {
  name: "Jinx - Rebel",
  abilities: [
    {
      id: "onDiscard",
      kind: "triggered",
      trigger: { event: "discarded", player: "you" },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "ready", target: "self" },
          { kind: "giveMight", target: "self", amount: 1, duration: "thisTurn" },
        ],
      },
    },
  ],
};
