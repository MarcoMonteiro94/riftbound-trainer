import type { CardScript } from "../schema";

/** "When I move to a battlefield, discard 1. / When I win a combat, draw 1." */
export const CORRUPT_ENFORCER: CardScript = {
  name: "Corrupt Enforcer",
  abilities: [
    {
      id: "onMoveToBattlefieldDiscard",
      kind: "triggered",
      trigger: {
        event: "unitMoved",
        filter: { self: true },
        destination: { type: "battlefield" },
      },
      effect: { kind: "discard", amount: 1 },
    },
    {
      id: "onWinCombatDraw",
      kind: "triggered",
      trigger: { event: "combatEnded", filter: { self: true } },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
