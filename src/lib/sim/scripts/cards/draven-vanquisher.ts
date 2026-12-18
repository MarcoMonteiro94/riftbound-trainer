import type { CardScript } from "../schema";

/**
 * "When I win a combat, play a Gold gear token exhausted. / When I attack or
 * defend, you may pay :rb_rune_fury:. If you do, give me +2 :rb_might: this turn."
 */
export const DRAVEN_VANQUISHER: CardScript = {
  name: "Draven - Vanquisher",
  abilities: [
    {
      id: "onWinCombatGold",
      kind: "triggered",
      printedLine: 0,
      trigger: { event: "combatEnded", filter: { self: true } },
      effect: { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
    },
    {
      id: "onAttackMayPayFury",
      kind: "triggered",
      printedLine: 1,
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      optional: true,
      cost: { power: ["fury"] },
      effect: { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
    },
    {
      id: "onDefendMayPayFury",
      kind: "triggered",
      printedLine: 1,
      trigger: { event: "combatStarted", role: "defender", filter: { self: true } },
      optional: true,
      cost: { power: ["fury"] },
      effect: { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
    },
  ],
};
