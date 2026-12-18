import type { CardScript } from "../schema";

/**
 * "When you play me, buff up to four friendly units. / When you spend a buff,
 * play a Gold gear token exhausted."
 */
export const FAE_DRAGON: CardScript = {
  name: "Fae Dragon",
  abilities: [
    {
      id: "onPlayBuffUpToFour",
      kind: "triggered",
      printedLine: 0,
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { upTo: 4 },
            bind: "units",
          },
          { kind: "buff", target: { bound: "units" } },
        ],
      },
    },
    {
      id: "onSpendBuffPlayGold",
      kind: "triggered",
      printedLine: 1,
      trigger: {
        event: "countersChanged",
        counter: "buff",
        counterChange: "spent",
        player: "you",
      },
      effect: { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
    },
  ],
};
