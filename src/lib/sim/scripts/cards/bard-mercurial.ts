import type { CardScript } from "../schema";

/**
 * "You may exhaust your legend as an additional cost to play me. When you
 * play me, if you paid the additional cost, move any number of your units to
 * an open battlefield."
 */
export const BARD_MERCURIAL: CardScript = {
  name: "Bard - Mercurial",
  abilities: [
    {
      id: "onPlayPaidMoveUnitsToOpenBattlefield",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "ifYouDid",
        additional: "legend",
        then: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              when: "resolution",
              filter: { type: "battlefield", battlefieldStatus: "open" },
              count: { exact: 1 },
              bind: "openField",
            },
            {
              kind: "choose",
              condition: { kind: "paidAdditional", id: "legend" },
              filter: { type: "unit", controller: "friendly" },
              count: "anyNumber",
              bind: "units",
            },
            {
              kind: "move",
              units: { bound: "units" },
              to: { bound: "openField" },
            },
          ],
        },
      },
    },
  ],
  additionalCosts: [
    {
      id: "legend",
      optional: true,
      cost: { exhaust: { filter: { type: "legend", controller: "friendly" } } },
    },
  ],
};
