import type { CardScript } from "../schema";

/**
 * "While you control 7 or more runes, prevent all damage that enemy spells
 * and abilities would deal to me."
 */
export const ESTEEMED_HIEROPHANT: CardScript = {
  name: "Esteemed Hierophant",
  abilities: [
    {
      id: "preventEnemySpellAbilityDamage",
      kind: "replacement",
      event: "dealDamage",
      filter: { self: true },
      condition: {
        kind: "all",
        conditions: [
          {
            kind: "count",
            filter: { type: "rune", controller: "friendly" },
            compare: { op: "gte", value: 7 },
          },
          { kind: "eventBy", whose: "opponent" },
          {
            kind: "any",
            conditions: [
              { kind: "eventSourceType", sourceType: "spell" },
              { kind: "eventSourceType", sourceType: "ability" },
            ],
          },
        ],
      },
      mode: "instead",
      replaceWith: "skip",
    },
  ],
};
