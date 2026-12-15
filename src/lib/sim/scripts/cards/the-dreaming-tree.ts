import type { CardScript } from "../schema";

/**
 * "When a player chooses a friendly unit here with a spell for the first time
 * each turn, they draw 1." The per-player limit counts the chooser; the draw
 * goes to that player.
 */
export const THE_DREAMING_TREE: CardScript = {
  name: "The Dreaming Tree",
  abilities: [
    {
      id: "onFirstSpellTarget",
      kind: "triggered",
      limit: { per: "turn", times: 1, perPlayer: true },
      trigger: {
        event: "targeted",
        sourceType: "spell",
        filter: { type: "unit", controller: "friendly", location: "here" },
      },
      effect: { kind: "draw", who: "eventPlayer", amount: 1 },
    },
  ],
};
