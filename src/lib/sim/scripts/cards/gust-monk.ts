import type { CardScript } from "../schema";

/**
 * "You may pay [1] as an additional cost to play me. When you play me, if you
 * paid the additional cost, banish a card from any trash to give a unit
 * [Assault 2] this turn."
 */
export const GUST_MONK: CardScript = {
  name: "Gust Monk",
  abilities: [
    {
      id: "onPlayPaidBanishGiveAssault",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "ifYouDid",
        additional: "energy",
        then: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              condition: { kind: "paidAdditional", id: "energy" },
              filter: { zone: "trash" },
              count: { exact: 1 },
              bind: "card",
            },
            {
              kind: "choose",
              condition: { kind: "paidAdditional", id: "energy" },
              filter: { type: "unit" },
              count: { exact: 1 },
              bind: "unit",
            },
            { kind: "banish", target: { bound: "card" } },
            {
              kind: "grantKeyword",
              target: { bound: "unit" },
              keyword: "assault",
              value: 2,
              duration: "thisTurn",
            },
          ],
        },
      },
    },
  ],
  additionalCosts: [{ id: "energy", optional: true, cost: { energy: 1 } }],
};
