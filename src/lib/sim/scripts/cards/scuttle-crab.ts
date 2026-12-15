import type { CardScript } from "../schema";

/**
 * "(Units with 0 Might can conquer and hold.) When you play me, draw 1.
 * [Deathknell][>] Choose an opponent. They reveal their hand. You can look at
 * their facedown cards this turn. Gain 1 XP."
 */
export const SCUTTLE_CRAB: CardScript = {
  name: "Scuttle Crab",
  abilities: [
    {
      id: "onPlayDraw",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "draw", amount: 1 },
    },
  ],
  keywords: [
    {
      id: "deathknell",
      ability: {
        id: "deathknellLookFacedown",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: {
          kind: "sequence",
          steps: [
            { kind: "choosePlayer", among: "opponent", bind: "opp" },
            { kind: "revealHand", who: { boundPlayer: { bound: "opp" } }, bind: "hand" },
            { kind: "seeFacedown", duration: "thisTurn" },
            { kind: "gainXp", amount: 1 },
          ],
        },
      },
    },
  ],
};
