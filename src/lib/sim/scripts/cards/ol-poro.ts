import type { CardScript } from "../schema";

/** "I can't be played on your first, second, or third turns." */
export const OL_PORO: CardScript = {
  name: "Ol' Poro",
  abilities: [
    {
      id: "cannotBePlayedEarly",
      kind: "passive",
      condition: {
        kind: "turnsStarted",
        whose: "you",
        compare: { op: "lte", value: 3 },
      },
      effects: [
        {
          affects: "self",
          op: { kind: "restriction", action: "playCard" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
