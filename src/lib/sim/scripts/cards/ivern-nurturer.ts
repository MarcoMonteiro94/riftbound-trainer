import type { CardScript } from "../schema";

const LOOK_UNIT_AND_BUFF = {
  kind: "sequence" as const,
  steps: [
    { kind: "look" as const, amount: 3, bind: "looked" },
    {
      kind: "chooseFromLooked" as const,
      from: { bound: "looked" },
      filter: { type: "unit" as const },
      count: { upTo: 1 },
      bind: "chosen",
    },
    {
      kind: "moveLooked" as const,
      target: { bound: "chosen" },
      to: "hand" as const,
      reveal: true as const,
      bind: "drawn",
    },
    { kind: "recycle" as const, target: { bound: "looked" } },
    {
      kind: "if" as const,
      condition: {
        kind: "any" as const,
        conditions: (["Bird", "Cat", "Dog", "Poro"] as const).map((tag) => ({
          kind: "count" as const,
          filter: {
            zone: "hand" as const,
            in: { bound: "drawn" },
            tags: [tag],
          },
          compare: { op: "gte" as const, value: 1 },
        })),
      },
      then: {
        kind: "doThis" as const,
        step: {
          kind: "sequence" as const,
          steps: [
            {
              kind: "choose" as const,
              filter: { type: "unit" as const, controller: "friendly" as const },
              count: { exact: 1 },
              bind: "friendlyUnit",
            },
            { kind: "buff" as const, target: { bound: "friendlyUnit" } },
          ],
        },
      },
    },
  ],
};

/**
 * "When you play me or when I hold, look at the top 3 cards of your Main Deck.
 * You may reveal a unit from among them and draw it. Recycle the rest. Then if
 * you revealed a Bird, Cat, Dog, or Poro, do this: [Buff] a friendly unit."
 */
export const IVERN_NURTURER: CardScript = {
  name: "Ivern - Nurturer",
  abilities: [
    {
      id: "onPlayLookUnitBuff",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: LOOK_UNIT_AND_BUFF,
    },
    {
      id: "onHoldLookUnitBuff",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: LOOK_UNIT_AND_BUFF,
    },
  ],
};
