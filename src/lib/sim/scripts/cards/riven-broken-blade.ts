import type { CardScript } from "../schema";

/**
 * "When I become exhausted, choose one that hasn't been chosen this turn –
 * • [Buff] me. • Spend my buff to [Stun] an enemy unit. • Spend my buff to
 * ready me."
 */
export const RIVEN_BROKEN_BLADE: CardScript = {
  name: "Riven - Broken Blade",
  abilities: [
    {
      id: "onExhaustedChooseMode",
      kind: "triggered",
      trigger: { event: "exhausted", filter: { self: true } },
      effect: {
        kind: "chooseMode",
        count: 1,
        excludeChosenThisTurn: true,
        modes: [
          { kind: "buff", target: "self" },
          {
            kind: "if",
            condition: { kind: "sourceBuffed" },
            then: {
              kind: "sequence",
              steps: [
                {
                  kind: "spendCounter",
                  target: "self",
                  counter: "buff",
                  amount: 1,
                },
                {
                  kind: "choose",
                  filter: { type: "unit", controller: "enemy" },
                  count: { exact: 1 },
                  bind: "enemy",
                },
                { kind: "stun", target: { bound: "enemy" } },
              ],
            },
          },
          {
            kind: "if",
            condition: { kind: "sourceBuffed" },
            then: {
              kind: "sequence",
              steps: [
                {
                  kind: "spendCounter",
                  target: "self",
                  counter: "buff",
                  amount: 1,
                },
                { kind: "ready", target: "self" },
              ],
            },
          },
        ],
      },
    },
  ],
};
