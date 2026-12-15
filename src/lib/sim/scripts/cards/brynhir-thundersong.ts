import type { CardScript } from "../schema";

/** "When you play me, opponents can't play cards this turn." */
export const BRYNHIR_THUNDERSONG: CardScript = {
  name: "Brynhir Thundersong",
  abilities: [
    {
      id: "silenceOpponents",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn" },
          ability: {
            id: "noCardsThisTurn",
            kind: "passive",
            effects: [
              {
                affects: { player: "opponent" },
                op: { kind: "restriction", action: "playCard" },
                duration: "whileSourceOnBoard",
              },
            ],
          },
        },
      },
    },
  ],
};
