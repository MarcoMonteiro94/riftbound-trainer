import type { CardScript } from "../schema";

/**
 * "When you conquer here, ready 2 runes at the end of this turn." The ending is a Delayed
 * Trigger that lasts this turn (391.2): it resolves in the Ending Step (317.1.a).
 */
export const TARGONS_PEAK: CardScript = {
  name: "Targon's Peak",
  abilities: [
    {
      id: "onConquerReadyAtEnd",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      effect: {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn" },
          ability: {
            id: "readyTwoRunesAtEnd",
            kind: "triggered",
            trigger: { event: "stepStarted", step: "ending" },
            effect: {
              kind: "sequence",
              steps: [
                {
                  kind: "choose",
                  filter: { type: "rune", controller: "friendly", exhausted: true },
                  count: { upTo: 2 },
                  bind: "runes",
                },
                { kind: "ready", target: { bound: "runes" } },
              ],
            },
          },
        },
      },
    },
  ],
};
