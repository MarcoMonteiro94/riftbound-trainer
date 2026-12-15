import type { CardScript } from "../schema";

/**
 * "When you play me, the next spell you play this turn costs [5] less.": a Play
 * Trigger creates a `once` Delayed Passive for this turn that discounts the
 * controller's next spell (391.4).
 */
export const RAGING_FIREBRAND: CardScript = {
  name: "Raging Firebrand",
  abilities: [
    {
      id: "nextSpellCheaper",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn", once: true, filter: { type: "spell" } },
          ability: {
            id: "nextSpellDiscount",
            kind: "passive",
            effects: [
              {
                affects: { player: "you" },
                op: { kind: "modifyCost", energy: -5 },
                duration: "thisTurn",
              },
            ],
          },
        },
      },
    },
  ],
};
