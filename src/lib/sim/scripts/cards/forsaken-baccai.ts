import type { CardScript } from "../schema";

/**
 * "If you control fewer runes than an opponent at the start of your Beginning
 * Phase, give me +1 :rb_might: this turn."
 */
export const FORSAKEN_BACCAI: CardScript = {
  name: "Forsaken Baccai",
  abilities: [
    {
      id: "onBeginningFewerRunesBuff",
      kind: "triggered",
      trigger: {
        event: "phaseStarted",
        phase: "beginning",
        player: "you",
        condition: {
          kind: "countCompare",
          left: { type: "rune", controller: "friendly" },
          right: { type: "rune", controller: "enemy" },
          op: "lt",
        },
      },
      effect: { kind: "giveMight", target: "self", amount: 1, duration: "thisTurn" },
    },
  ],
};
