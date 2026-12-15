import type { CardScript } from "../schema";

/**
 * "[Action] Choose a unit. Kill it the next time it takes damage this turn. [Legion] — Kill it
 * now instead."
 */
export const NOXIAN_GUILLOTINE: CardScript = {
  name: "Noxian Guillotine",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
      {
        kind: "if",
        condition: { kind: "youPlayedAnotherCardThisTurn" },
        then: { kind: "kill", target: { bound: "target" } },
        else: {
          kind: "createDelayed",
          delayed: {
            window: { duration: "thisTurn", once: true },
            ability: {
              id: "guillotineNextDamage",
              kind: "triggered",
              trigger: { event: "damageDealt", filter: { in: { bound: "target" } } },
              effect: { kind: "kill", target: { bound: "target" } },
            },
          },
        },
      },
    ],
  },
};
