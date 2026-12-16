import type { CardScript } from "../schema";

/**
 * "When you play me, spend any number of buffs. For each buff spent, channel
 * 1 rune exhausted."
 */
export const ALBUS_FERROS: CardScript = {
  name: "Albus Ferros",
  abilities: [
    {
      id: "onPlaySpendBuffsChannel",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            when: "resolution",
            filter: { type: "unit", controller: "friendly", buffed: true },
            count: "anyNumber",
            bind: "spent",
          },
          {
            kind: "spendCounter",
            target: { bound: "spent" },
            counter: "buff",
            amount: { bound: "spent" },
          },
          {
            kind: "repeat",
            times: { bound: "spent" },
            step: { kind: "channel", amount: 1, exhausted: true },
          },
        ],
      },
    },
  ],
};
