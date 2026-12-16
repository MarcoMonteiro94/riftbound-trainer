import type { CardScript } from "../schema";

/**
 * "[Reaction]. Choose a battlefield. Give friendly units here [Shield 2] this
 * turn."
 */
export const FOR_DEMACIA: CardScript = {
  name: "For Demacia!",
  abilities: [],
  keywords: [{ id: "reaction" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "battlefield" },
        count: { exact: 1 },
        bind: "field",
      },
      {
        kind: "grantKeyword",
        target: { type: "unit", controller: "friendly", at: { bound: "field" } },
        keyword: "shield",
        value: 2,
        duration: "thisTurn",
      },
    ],
  },
};
