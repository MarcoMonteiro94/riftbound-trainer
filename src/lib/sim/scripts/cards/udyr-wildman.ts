import type { CardScript } from "../schema";

/**
 * "Spend my buff: Choose one you've not chosen this turn —
 * • Deal 2 to a unit at a battlefield.
 * • Stun a unit at a battlefield.
 * • Ready me.
 * • Give me [Ganking] this turn."
 */
export const UDYR_WILDMAN: CardScript = {
  name: "Udyr - Wildman",
  abilities: [
    {
      id: "spendBuffChooseMode",
      kind: "activated",
      cost: { spendBuff: { filter: { type: "unit", controller: "friendly", self: true } } },
      effect: {
        kind: "chooseMode",
        count: 1,
        excludeChosenThisTurn: true,
        modes: [
          {
            kind: "sequence",
            steps: [
              {
                kind: "choose",
                filter: { type: "unit", location: "battlefield" },
                count: { exact: 1 },
                bind: "unit",
              },
              { kind: "deal", target: { bound: "unit" }, amount: 2 },
            ],
          },
          {
            kind: "sequence",
            steps: [
              {
                kind: "choose",
                filter: { type: "unit", location: "battlefield" },
                count: { exact: 1 },
                bind: "unit",
              },
              { kind: "stun", target: { bound: "unit" } },
            ],
          },
          { kind: "ready", target: "self" },
          {
            kind: "grantKeyword",
            target: "self",
            keyword: "ganking",
            duration: "thisTurn",
          },
        ],
      },
    },
  ],
};
