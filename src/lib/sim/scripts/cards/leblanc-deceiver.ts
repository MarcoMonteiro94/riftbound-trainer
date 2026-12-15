import type { CardScript } from "../schema";

/**
 * "When you conquer or hold, you may discard 1 and exhaust me to play a ready
 * Reflection unit token there. It becomes a copy of another unit there. Give
 * it [Temporary]."
 *
 * The trigger reads the battlefield of the Score (`eventBattlefield`). Playing
 * the token puts it on the chain, so the copy and its choice happen in a
 * Reflexive Trigger once the token is on the board; the copy source is another
 * unit at that same battlefield.
 */
export const LEBLANC_DECEIVER: CardScript = {
  name: "LeBlanc - Deceiver",
  abilities: [
    {
      id: "onScorePlayReflection",
      kind: "triggered",
      trigger: { event: "scored", player: "you" },
      optional: true,
      cost: { discard: { count: 1 }, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "playToken",
            token: "Reflection",
            count: 1,
            location: "eventBattlefield",
            exhausted: false,
            keywords: [{ id: "temporary" }],
            bind: "token",
          },
          {
            kind: "doThis",
            step: {
              kind: "sequence",
              steps: [
                {
                  kind: "choose",
                  filter: {
                    type: "unit",
                    atEventBattlefield: true,
                    not: { in: { bound: "token" } },
                  },
                  count: { exact: 1 },
                  bind: "model",
                },
                {
                  kind: "copyTraits",
                  target: { bound: "token" },
                  from: { bound: "model" },
                },
              ],
            },
          },
        ],
      },
    },
  ],
};
