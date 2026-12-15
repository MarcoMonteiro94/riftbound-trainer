import type { CardScript } from "../schema";

/**
 * "This costs [2] less if you choose a Bird, Cat, Dog, or Poro. Play a unit
 * with cost no more than [2] and no more than one Power from your trash,
 * ignoring its cost."
 */
export const UNDYING_LOYALTY: CardScript = {
  name: "Undying Loyalty",
  abilities: [
    {
      id: "loyaltyDiscount",
      kind: "passive",
      condition: {
        kind: "any",
        conditions: (["Bird", "Cat", "Dog", "Poro"] as const).map((tag) => ({
          kind: "count" as const,
          filter: {
            type: "unit" as const,
            zone: "trash" as const,
            controller: "friendly" as const,
            cost: { op: "lte" as const, value: 2 },
            powerCost: { op: "lte" as const, value: 1 },
            tags: [tag],
          },
          compare: { op: "gte" as const, value: 1 },
        })),
      },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyCost", discount: { component: "energy", amount: 2 } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  effect: {
    kind: "playCardFrom",
    from: "trash",
    filter: {
      type: "unit",
      cost: { op: "lte", value: 2 },
      powerCost: { op: "lte", value: 1 },
    },
    cost: { ignore: { all: true } },
  },
};
