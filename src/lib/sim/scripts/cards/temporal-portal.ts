import type { CardScript } from "../schema";

/**
 * ":rb_rune_rainbow:, :rb_exhaust:: Give the next spell you play this turn
 * [Repeat] equal to its cost." A `once` Delayed Passive grants [Repeat] with
 * the spell's printed cost to the next friendly spell on the Chain.
 */
export const TEMPORAL_PORTAL: CardScript = {
  name: "Temporal Portal",
  abilities: [
    {
      id: "exhaustNextSpellRepeat",
      kind: "activated",
      cost: { power: ["A"], exhaustSelf: true },
      effect: {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn", once: true, filter: { type: "spell" } },
          ability: {
            id: "nextSpellRepeat",
            kind: "passive",
            effects: [
              {
                affects: { type: "spell", controller: "friendly", zone: "chain" },
                op: {
                  kind: "grantKeyword",
                  keyword: { id: "repeat", value: { printedCost: true } },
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
