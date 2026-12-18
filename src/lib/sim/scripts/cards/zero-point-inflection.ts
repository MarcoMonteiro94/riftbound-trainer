import type { CardScript } from "../schema";

/**
 * "When you play a card, draw 2. When you draw 1 or more cards with 9 or more
 * other cards in your hand, discard your hand, kill this, and choose an
 * opponent. They score 1 point."
 */
export const ZERO_POINT_INFLECTION: CardScript = {
  name: "Zero Point Inflection",
  abilities: [
    {
      id: "onPlayCardDrawTwo",
      kind: "triggered",
      printedLine: 0,
      trigger: { event: "cardPlayed", player: "you" },
      effect: { kind: "draw", amount: 2 },
    },
    {
      id: "onDrawWithNineOtherDiscardAndScore",
      kind: "triggered",
      printedLine: 1,
      trigger: {
        event: "drew",
        player: "you",
        condition: {
          kind: "handSize",
          whose: "you",
          compare: { op: "gte", value: 9 },
          excludingEvent: true,
        },
      },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "discard", allHand: true },
          { kind: "kill", target: "self" },
          { kind: "choosePlayer", among: "opponent", bind: "opp" },
          { kind: "gainPoint", amount: 1, player: { boundPlayer: { bound: "opp" } } },
        ],
      },
    },
  ],
};
