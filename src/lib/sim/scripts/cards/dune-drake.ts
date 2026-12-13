import type { CardScript } from "../schema";

/** "When I attack, give me +2 Might this turn if there is a ready enemy unit here." */
export const DUNE_DRAKE: CardScript = {
  name: "Dune Drake",
  abilities: [
    {
      id: "onAttackBuff",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      effect: {
        kind: "if",
        condition: {
          kind: "count",
          filter: { type: "unit", controller: "enemy", location: "here", exhausted: false },
          compare: { op: "gte", value: 1 },
        },
        then: { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
      },
    },
  ],
};
