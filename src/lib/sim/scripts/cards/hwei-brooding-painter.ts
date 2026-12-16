import type { CardScript } from "../schema";

/** The discarded card is still the bound object in the Trash (or Banishment). */
const discardedType = (type: "spell" | "gear" | "unit") => ({
  kind: "count" as const,
  filter: {
    in: { bound: "discarded" },
    anyOf: [
      { type, zone: "trash" as const },
      { type, zone: "banishment" as const },
    ],
  },
  compare: { op: "gte" as const, value: 1 },
});

/**
 * "When I move, draw 1, then discard 1. Then, do the following based on the
 * discarded card's type: • Spell — Draw 1. • Gear — Ready up to 2 runes. •
 * Unit — Give me +3 Might this turn."
 */
export const HWEI_BROODING_PAINTER: CardScript = {
  name: "Hwei - Brooding Painter",
  abilities: [
    {
      id: "onMoveDrawDiscardByType",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "draw", amount: 1 },
          { kind: "discard", amount: 1, bind: "discarded" },
          {
            kind: "if",
            condition: discardedType("spell"),
            then: { kind: "draw", amount: 1 },
            else: {
              kind: "if",
              condition: discardedType("gear"),
              then: {
                kind: "sequence",
                steps: [
                  {
                    kind: "choose",
                    filter: { type: "rune", controller: "friendly", exhausted: true },
                    count: { upTo: 2 },
                    bind: "runes",
                  },
                  { kind: "ready", target: { bound: "runes" } },
                ],
              },
              else: {
                kind: "if",
                condition: discardedType("unit"),
                then: {
                  kind: "giveMight",
                  target: "self",
                  amount: 3,
                  duration: "thisTurn",
                },
              },
            },
          },
        ],
      },
    },
  ],
};
