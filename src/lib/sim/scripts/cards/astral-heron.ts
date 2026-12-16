import type { CardScript } from "../schema";

/**
 * "When you play your first card each turn, if I'm at a battlefield, your
 * next card costs [2][rainbow][rainbow] less." A `once` Delayed Passive for
 * this turn discounts the controller's next card by 2 Energy and 2 Power.
 */
export const ASTRAL_HERON: CardScript = {
  name: "Astral Heron",
  abilities: [
    {
      id: "firstCardNextDiscount",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "you",
        first: true,
        condition: { kind: "source", filter: { location: "battlefield" } },
      },
      effect: {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn", once: true },
          ability: {
            id: "nextCardDiscount",
            kind: "passive",
            effects: [
              {
                affects: { player: "you" },
                op: {
                  kind: "modifyCost",
                  discount: { component: "energy", amount: 2 },
                },
                duration: "thisTurn",
              },
              {
                affects: { player: "you" },
                op: {
                  kind: "modifyCost",
                  discount: { component: "power", amount: 2 },
                },
                duration: "thisTurn",
              },
            ],
          },
        },
      },
    },
  ],
};
