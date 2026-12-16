import type { CardScript } from "../schema";

/**
 * "At the end of your turn, recycle all your runes, then channel 4 runes
 * exhausted."
 */
export const COALESCED_ENERGY: CardScript = {
  name: "Coalesced Energy",
  abilities: [
    {
      id: "endOfTurnRecycleChannel",
      kind: "triggered",
      trigger: { event: "stepStarted", step: "ending", player: "you" },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "recycle", target: { type: "rune", controller: "friendly" } },
          { kind: "channel", amount: 4, exhausted: true },
        ],
      },
    },
  ],
};
