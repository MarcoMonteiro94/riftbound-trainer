import type { CardScript } from "../schema";

/**
 * "[Deploy]. When one or more friendly units attack here, give one of them +2
 * Might this turn. When you hold here, you may return this to its owner's hand."
 */
export const DEMACIAN_STANDARD: CardScript = {
  name: "Demacian Standard",
  abilities: [
    {
      id: "onAttackHereGiveMight",
      kind: "triggered",
      printedLine: 1,
      trigger: {
        event: "combatStarted",
        role: "attacker",
        here: true,
        filter: { type: "unit", controller: "friendly", location: "here" },
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly", location: "here", attacking: true },
            count: { exact: 1 },
            bind: "attacker",
          },
          { kind: "giveMight", target: { bound: "attacker" }, amount: 2, duration: "thisTurn" },
        ],
      },
    },
    {
      id: "onHoldMayReturn",
      kind: "triggered",
      printedLine: 2,
      trigger: { event: "scored", method: "hold", player: "you", here: true },
      effect: { kind: "may", step: { kind: "returnToHand", target: "self" } },
    },
  ],
  keywords: [{ id: "deploy" }],
};
