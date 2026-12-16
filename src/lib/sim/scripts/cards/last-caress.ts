import type { CardScript } from "../schema";

/**
 * "[Reaction]. The next unit you play this turn, even from face down, can be
 * played to any battlefield. When you play it, [Buff] it."
 */
export const LAST_CARESS: CardScript = {
  name: "Last Caress",
  abilities: [],
  keywords: [{ id: "reaction" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn", once: true, filter: { type: "unit" } },
          ability: {
            id: "nextUnitAnyBattlefield",
            kind: "passive",
            effects: [
              {
                affects: { player: "you" },
                op: { kind: "permission", toLocation: "battlefield", types: ["unit"] },
                duration: "thisTurn",
              },
            ],
          },
        },
      },
      {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn", once: true },
          ability: {
            id: "nextUnitBuff",
            kind: "triggered",
            trigger: { event: "cardPlayed", filter: { type: "unit", controller: "friendly" } },
            effect: { kind: "buff", target: { bound: "it" } },
          },
        },
      },
    ],
  },
};
