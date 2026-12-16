import type { CardScript } from "../schema";

/**
 * "[Action]. Give a friendly unit +3 Might this turn. Then choose an enemy
 * unit. They deal damage equal to their Mights to each other." The damages
 * read the units' Mights live, after the +3 (they are not snapshotted at the
 * start of resolution).
 */
export const GENTLEMENS_DUEL: CardScript = {
  name: "Gentlemen's Duel",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "friendly",
      },
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "enemy",
      },
      {
        kind: "giveMight",
        target: { bound: "friendly" },
        amount: 3,
        duration: "thisTurn",
      },
      {
        kind: "deal",
        target: { bound: "enemy" },
        amount: { live: { mightOf: { bound: "friendly" } } },
      },
      {
        kind: "deal",
        target: { bound: "friendly" },
        amount: { live: { mightOf: { bound: "enemy" } } },
      },
    ],
  },
};
