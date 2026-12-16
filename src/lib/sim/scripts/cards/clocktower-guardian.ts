import type { CardScript } from "../schema";

const predictThree = { kind: "predict" as const, amount: 3 };

/**
 * "When you play me or when I hold, [Predict 3].
 * [Deathknell] Banish the top card of your Main Deck. You may play it,
 * ignoring its Energy cost."
 */
export const CLOCKTOWER_GUARDIAN: CardScript = {
  name: "Clocktower Guardian",
  abilities: [
    {
      id: "onPlayPredictThree",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: predictThree,
    },
    {
      id: "onHoldPredictThree",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: predictThree,
    },
  ],
  keywords: [
    {
      id: "deathknell",
      ability: {
        id: "deathknellPlayTopCard",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: {
          kind: "sequence",
          steps: [
            { kind: "reveal", amount: 1, bind: "top" },
            {
              kind: "if",
              condition: { kind: "bound", bound: "top" },
              then: {
                kind: "sequence",
                steps: [
                  { kind: "banish", target: { bound: "top" }, bind: "banished" },
                  {
                    kind: "may",
                    step: {
                      kind: "playCardFrom",
                      from: "banishment",
                      filter: { in: { bound: "banished" } },
                      cost: { ignore: { energy: true } },
                    },
                  },
                ],
              },
            },
          ],
        },
      },
    },
  ],
};
