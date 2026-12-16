import type { CardScript } from "../schema";

/**
 * "At the start of each player's first Beginning Phase, that player channels
 * 1 rune." `eventPlayerTurn` reads the turn player's turns started (the
 * event player of a Beginning Phase), so only each player's first one does
 * anything.
 */
export const OBELISK_OF_POWER: CardScript = {
  name: "Obelisk of Power",
  abilities: [
    {
      id: "firstBeginningChannel",
      kind: "triggered",
      actor: "eventPlayer",
      trigger: { event: "phaseStarted", phase: "beginning" },
      effect: {
        kind: "if",
        condition: { kind: "eventPlayerTurn", compare: { op: "eq", value: 1 } },
        then: { kind: "channel", amount: 1 },
      },
    },
  ],
};
