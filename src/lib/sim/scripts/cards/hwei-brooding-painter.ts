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
 *
 * Every type the discarded card has triggers its own Reflexive Trigger (FAQ
 * 11695/11749: a Unit Gear gives both +3 Might and Ready up to 2 runes), in
 * the order its controller chooses.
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
            kind: "doThisWhen",
            branches: [
              {
                condition: discardedType("spell"),
                label: "Draw 1",
                step: { kind: "draw", amount: 1 },
              },
              {
                condition: discardedType("gear"),
                label: "Ready up to 2 runes",
                step: {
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
              },
              {
                condition: discardedType("unit"),
                label: "Give me +3 Might this turn",
                step: {
                  kind: "giveMight",
                  target: "self",
                  amount: 3,
                  duration: "thisTurn",
                },
              },
            ],
          },
        ],
      },
    },
  ],
};
