import type { CardScript } from "../schema";

/**
 * "When I move, reveal the top card of your Main Deck. If it's [Mighty], draw
 * it. Otherwise, recycle it."
 */
export const RAVING_WITNESS: CardScript = {
  name: "Raving Witness",
  abilities: [
    {
      id: "onMoveRevealMightyDraw",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "reveal", amount: 1, bind: "revealed" },
          {
            kind: "if",
            condition: {
              kind: "count",
              filter: { type: "unit", mighty: true, zone: "mainDeck", in: { bound: "revealed" } },
              compare: { op: "gte", value: 1 },
            },
            then: { kind: "moveLooked", target: { bound: "revealed" }, to: "hand" },
            else: { kind: "recycle", target: { bound: "revealed" } },
          },
        ],
      },
    },
  ],
};
