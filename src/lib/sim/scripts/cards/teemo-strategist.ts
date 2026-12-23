import type { CardScript } from "../schema";

/**
 * "[Hidden]. When I defend, choose an enemy unit here and reveal the top 5
 * cards of your Main Deck. Deal 1 to that unit for each card with [Hidden]
 * revealed this way, then recycle the revealed cards." (errata, #1405): the
 * unit is chosen as the trigger is finalized, before the reveal.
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
  ],
};
