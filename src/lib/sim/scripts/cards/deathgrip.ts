import type { CardScript } from "../schema";

/**
 * "[Reaction]. Kill a friendly unit to give +:rb_might: equal to its Might to
 * another friendly unit this turn. Draw 1." 359.3.e.14.b: the "to give" is
 * linked to the kill, so a death that was replaced gives no Might.
 */
export const DEATHGRIP: CardScript = {
  name: "Deathgrip",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "killed",
      },
      {
        kind: "choose",
        filter: {
          type: "unit",
          controller: "friendly",
          not: { in: { bound: "killed" } },
        },
        count: { exact: 1 },
        bind: "other",
      },
      { kind: "kill", target: { bound: "killed" } },
      {
        kind: "ifYouDid",
        then: {
          kind: "giveMight",
          target: { bound: "other" },
          amount: { mightOf: { bound: "killed" } },
          duration: "thisTurn",
        },
      },
      { kind: "draw", amount: 1 },
    ],
  },
};
