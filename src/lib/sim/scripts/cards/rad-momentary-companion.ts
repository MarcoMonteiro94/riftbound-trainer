import type { CardScript } from "../schema";

/**
 * "[Hidden]. When you play me, if it's not your turn, give me [Temporary]."
 */
export const MOMENTARY_COMPANION: CardScript = {
  name: "Momentary Companion",
  abilities: [
    {
      id: "onPlayOffTurnTemporary",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: { kind: "turn", whose: "opponents" },
      },
      effect: { kind: "grantKeyword", target: "self", keyword: "temporary" },
    },
  ],
  keywords: [{ id: "hidden" }],
};
