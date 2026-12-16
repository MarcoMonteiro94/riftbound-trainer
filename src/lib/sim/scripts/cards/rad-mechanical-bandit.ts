import type { CardScript } from "../schema";

/**
 * "At the start of your Beginning Phase, each player reveals the top card of
 * their Main Deck. If you revealed a card with the lowest energy cost, draw
 * it. Recycle the rest."
 */
export const MECHANICAL_BANDIT: CardScript = {
  name: "Mechanical Bandit",
  abilities: [
    {
      id: "beginningRevealLowest",
      kind: "triggered",
      trigger: { event: "phaseStarted", phase: "beginning", player: "you" },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "reveal", who: "you", amount: 1, bind: "mine" },
          { kind: "reveal", who: "opponent", amount: 1, bind: "theirs" },
          {
            kind: "if",
            condition: {
              kind: "all",
              conditions: [
                { kind: "bound", bound: "mine" },
                {
                  kind: "any",
                  conditions: [
                    { kind: "not", condition: { kind: "bound", bound: "theirs" } },
                    {
                      kind: "attributeCompare",
                      left: { attribute: "cost", of: { bound: "mine" } },
                      op: "lte",
                      right: { attribute: "cost", of: { bound: "theirs" } },
                    },
                  ],
                },
              ],
            },
            then: {
              kind: "sequence",
              steps: [
                { kind: "moveLooked", target: { bound: "mine" }, to: "hand" },
                { kind: "recycle", target: { bound: "theirs" } },
              ],
            },
            else: {
              kind: "sequence",
              steps: [
                { kind: "recycle", target: { bound: "mine" } },
                { kind: "recycle", target: { bound: "theirs" } },
              ],
            },
          },
        ],
      },
    },
  ],
};
