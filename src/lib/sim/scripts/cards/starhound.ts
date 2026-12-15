import type { CardScript } from "../schema";

/**
 * "When you play me, return a Bird, Cat, Dog, or Poro from your trash to
 * your hand." The union is one `choose` over `anyOf` tag branches.
 */
export const STARHOUND: CardScript = {
  name: "Starhound",
  abilities: [
    {
      id: "onPlayReturnBeast",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: {
              anyOf: (["Bird", "Cat", "Dog", "Poro"] as const).map((tag) => ({
                type: "unit" as const,
                zone: "trash" as const,
                controller: "friendly" as const,
                tags: [tag],
              })),
            },
            count: { exact: 1 },
            bind: "card",
          },
          { kind: "returnToHand", target: { bound: "card" } },
        ],
      },
    },
  ],
};
