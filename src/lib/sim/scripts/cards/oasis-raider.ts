import type { CardScript } from "../schema";

/**
 * "If you control fewer runes than an opponent at the start of your Beginning
 * Phase, give me +2 :rb_might: and [Ganking] this turn."
 */
export const OASIS_RAIDER: CardScript = {
  name: "Oasis Raider",
  abilities: [
    {
      id: "onBeginningFewerRunesBuffGanking",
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
      effect: {
        kind: "sequence",
        steps: [
          { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
          { kind: "grantKeyword", target: "self", keyword: "ganking", duration: "thisTurn" },
        ],
      },
    },
  ],
};
