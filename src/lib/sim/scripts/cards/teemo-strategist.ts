import type { CardScript } from "../schema";

/**
 * "[Hidden]. When I defend or I'm played from [Hidden], reveal the top 5 cards
 * of your Main Deck. Deal 1 to an enemy unit here for each card with [Hidden],
 * then recycle them."
 */
const revealAndDamage = {
  kind: "sequence",
  steps: [
    {
      kind: "choose",
      filter: { type: "unit", controller: "enemy", location: "here" },
      count: { exact: 1 },
      bind: "enemy",
    },
    { kind: "reveal", amount: 5, bind: "revealed" },
    {
      kind: "deal",
      target: { bound: "enemy" },
      amount: {
        countOf: {
          zone: "mainDeck",
          in: { bound: "revealed" },
          keyword: "hidden",
        },
      },
    },
    { kind: "recycle", target: { bound: "revealed" } },
  ],
} as const;

export const TEEMO_STRATEGIST: CardScript = {
  name: "Teemo - Strategist",
  keywords: [{ id: "hidden" }],
  abilities: [
    {
      id: "onDefendRevealAndDamage",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "defender", filter: { self: true } },
      effect: revealAndDamage,
    },
    {
      id: "onPlayedFromHiddenRevealAndDamage",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true, playedFrom: "facedown" },
      },
      effect: revealAndDamage,
    },
  ],
};
