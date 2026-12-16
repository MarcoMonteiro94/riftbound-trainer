import type { CardScript } from "../schema";

/**
 * "When you hold here, give your next spell this turn [Repeat] equal to its
 * base cost." A `once` Delayed Passive grants [Repeat] with the next friendly
 * spell's printed cost to it on the Chain (206).
 */
export const THE_ACADEMY: CardScript = {
  name: "The Academy",
  abilities: [
    {
      id: "onHoldNextSpellRepeat",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", player: "you", here: true },
      effect: {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn", once: true, filter: { type: "spell" } },
          ability: {
            id: "nextSpellBaseRepeat",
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
