import type { CardScript } from "../schema";

/**
 * "At the start of each player's first Beginning Phase, that player gains 1
 * point." The event player's turn count gates the point, so later Beginning
 * Phases add nothing.
 */
export const THE_ARENAS_GREATEST: CardScript = {
  name: "The Arena's Greatest",
  abilities: [
    {
      id: "firstBeginningGainPoint",
      kind: "triggered",
      actor: "eventPlayer",
      trigger: { event: "phaseStarted", phase: "beginning" },
      effect: {
        kind: "if",
        condition: { kind: "eventPlayerTurn", compare: { op: "eq", value: 1 } },
        then: { kind: "gainPoint", amount: 1 },
      },
    },
  ],
};
