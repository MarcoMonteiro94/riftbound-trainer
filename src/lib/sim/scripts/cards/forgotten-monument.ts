import type { CardScript } from "../schema";

/** "Players can't score here until their third turn." */
export const FORGOTTEN_MONUMENT: CardScript = {
  name: "Forgotten Monument",
  abilities: [
    {
      id: "noScoreYouBeforeThirdTurn",
      kind: "passive",
      condition: { kind: "turnsStarted", whose: "you", compare: { op: "lt", value: 3 } },
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "restriction", action: "score", at: "here" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "noScoreOpponentBeforeThirdTurn",
      kind: "passive",
      condition: { kind: "turnsStarted", whose: "opponent", compare: { op: "lt", value: 3 } },
      effects: [
        {
          affects: { player: "opponent" },
          op: { kind: "restriction", action: "score", at: "here" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
