import type { CardScript } from "../schema";

/**
 * "When you play me or another Dragon, ready up to 2 runes." Its own play is a
 * Play Effect (383.4.a, `filter.self`); another friendly Dragon played while it
 * is on the board is a separate trigger (`filter.self: false`). Only exhausted
 * runes are worth choosing, up to two.
 */
const READY_UP_TO_TWO_RUNES = {
  kind: "sequence" as const,
  steps: [
    {
      kind: "choose" as const,
      filter: { type: "rune" as const, controller: "friendly" as const, exhausted: true },
      count: { upTo: 2 },
      bind: "runes",
    },
    { kind: "ready" as const, target: { bound: "runes" } },
  ],
};

export const GENTLE_GEMDRAGON: CardScript = {
  name: "Gentle Gemdragon",
  abilities: [
    {
      id: "onPlaySelfReadyRunes",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: READY_UP_TO_TWO_RUNES,
    },
    {
      id: "onPlayAnotherDragonReadyRunes",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { type: "unit", tags: ["Dragon"], self: false },
        player: "you",
      },
      effect: READY_UP_TO_TWO_RUNES,
    },
  ],
};
