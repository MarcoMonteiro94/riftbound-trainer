import type { CardScript } from "../schema";

/**
 * "Return up to two cards with [Hidden] from your trash to your hand. You can
 * hide cards ignoring costs this turn."
 */
export const GUERILLA_WARFARE: CardScript = {
  name: "Guerilla Warfare",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { zone: "trash", controller: "friendly", keyword: "hidden" },
        count: { upTo: 2 },
        bind: "cards",
      },
      { kind: "returnToHand", target: { bound: "cards" } },
      {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn" },
          ability: {
            id: "hideIgnoringCosts",
            kind: "passive",
            effects: [
              {
                affects: { player: "you" },
                op: { kind: "hideCost", ignore: true },
                duration: "whileSourceOnBoard",
              },
            ],
          },
        },
      },
    ],
  },
};
