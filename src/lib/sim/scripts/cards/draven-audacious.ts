import type { CardScript } from "../schema";

/**
 * "[Deflect]. The first time I win a combat each turn, you score 1 point.
 * When I die in combat, choose an opponent. They score 1 point."
 */
export const DRAVEN_AUDACIOUS: CardScript = {
  name: "Draven - Audacious",
  abilities: [
    {
      id: "firstCombatWinScore",
      kind: "triggered",
      limit: { per: "turn", times: 1 },
      trigger: { event: "combatEnded", player: "you", filter: { self: true } },
      effect: { kind: "gainPoint", amount: 1 },
    },
    {
      id: "dieInCombatOpponentScores",
      kind: "triggered",
      trigger: { event: "unitKilled", filter: { self: true, inCombat: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choosePlayer", among: "opponent", bind: "opp" },
          { kind: "gainPoint", player: { boundPlayer: { bound: "opp" } }, amount: 1 },
        ],
      },
    },
  ],
  keywords: [{ id: "deflect" }],
};
