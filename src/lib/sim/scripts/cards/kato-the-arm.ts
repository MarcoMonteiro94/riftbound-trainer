import type { CardScript } from "../schema";

/**
 * "[Deflect]. When I move to a battlefield, give another friendly unit my
 * keywords and +Might equal to my Might this turn." (The erratum keeps the
 * boost on another friendly unit, never Kato himself.)
 */
export const KATO_THE_ARM: CardScript = {
  name: "Kato the Arm",
  abilities: [
    {
      id: "onMoveShareKeywordsAndMight",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true, location: "battlefield" } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly", self: false },
            count: { exact: 1 },
            bind: "unit",
          },
          {
            kind: "grantKeywordsFrom",
            target: { bound: "unit" },
            from: "self",
            duration: "thisTurn",
          },
          {
            kind: "giveMight",
            target: { bound: "unit" },
            amount: { mightOf: "self" },
            duration: "thisTurn",
          },
        ],
      },
    },
  ],
  keywords: [{ id: "deflect" }, { id: "weaponmaster" }],
};
