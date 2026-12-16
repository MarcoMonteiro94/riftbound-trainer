import type { CardScript } from "../schema";

/**
 * "Each player chooses 2 units, 2 gear, 2 runes, and 2 cards in their hands.
 * Recycle the rest." With fewer than two of a kind, the choice takes all of
 * them (355.13). The unchosen objects of all kinds are recycled in one
 * instruction (417.5.a: their owner chooses the order; runes go to the Rune
 * Deck and the rest to the Main Deck).
 */
export const DIVINE_JUDGMENT: CardScript = {
  name: "Divine Judgment",
  abilities: [],
  effect: {
    kind: "eachPlayer",
    step: {
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          when: "resolution",
          filter: { type: "unit", controller: "friendly" },
          count: { exact: 2 },
          bind: "units",
        },
        {
          kind: "choose",
          when: "resolution",
          filter: { type: "gear", controller: "friendly" },
          count: { exact: 2 },
          bind: "gear",
        },
        {
          kind: "choose",
          when: "resolution",
          filter: { type: "rune", controller: "friendly" },
          count: { exact: 2 },
          bind: "runes",
        },
        {
          kind: "choose",
          when: "resolution",
          filter: { zone: "hand", controller: "friendly" },
          count: { exact: 2 },
          bind: "cards",
        },
        {
          kind: "recycle",
          target: {
            anyOf: [
              {
                type: "unit",
                controller: "friendly",
                not: { in: { bound: "units" } },
              },
              {
                type: "gear",
                controller: "friendly",
                not: { in: { bound: "gear" } },
              },
              {
                type: "rune",
                controller: "friendly",
                not: { in: { bound: "runes" } },
              },
              {
                zone: "hand",
                controller: "friendly",
                not: { zone: "hand", in: { bound: "cards" } },
              },
            ],
          },
        },
      ],
    },
  },
};
