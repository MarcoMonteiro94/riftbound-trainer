import type { CardScript } from "../schema";

/**
 * "When you play me, draw 1. [Empower] [3]. [Empowered][>] Your spells and
 * abilities can't be countered. If a spell or ability you control would give
 * -Might to a unit it chooses, it gives an additional -1 Might."
 */
export const MEL_NEWLY_AWAKENED: CardScript = {
  name: "Mel - Newly Awakened",
  abilities: [
    {
      id: "onPlayDraw",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "draw", amount: 1 },
    },
  ],
  keywords: [
    { id: "empower", value: { energy: 3 } },
    {
      id: "empowered",
      ability: {
        id: "empoweredUncounterable",
        kind: "passive",
        effects: [
          {
            affects: { player: "you" },
            op: { kind: "restriction", action: "counter" },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
    {
      id: "empowered",
      ability: {
        id: "empoweredExtraMinusMight",
        kind: "replacement",
        event: "wouldGiveMight",
        filter: { type: "unit" },
        condition: {
          kind: "all",
          conditions: [
            { kind: "eventBy", whose: "you" },
            {
              kind: "any",
              conditions: [
                { kind: "eventSourceType", sourceType: "spell" },
                { kind: "eventSourceType", sourceType: "ability" },
              ],
            },
            { kind: "eventChooses", value: true },
            { kind: "eventAmount", compare: { op: "lt", value: 0 } },
          ],
        },
        mode: "as",
        replaceWith: [{ kind: "modifyEvent", mightAmount: { add: -1 } }],
      },
    },
  ],
};
