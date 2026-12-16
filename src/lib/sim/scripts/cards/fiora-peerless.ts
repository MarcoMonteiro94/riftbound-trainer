import type { CardScript } from "../schema";

/** "When I attack or defend one on one, double my Might this combat." */
export const FIORA_PEERLESS: CardScript = {
  name: "Fiora - Peerless",
  abilities: [
    {
      id: "doubleMightOnAttackOneOnOne",
      kind: "triggered",
      trigger: {
        event: "combatStarted",
        role: "attacker",
        filter: { self: true },
        condition: {
          kind: "all",
          conditions: [
            {
              kind: "countAtLocation",
              filter: { type: "unit", controller: "friendly" },
              compare: { op: "eq", value: 1 },
            },
            {
              kind: "countAtLocation",
              filter: { type: "unit", controller: "enemy" },
              compare: { op: "eq", value: 1 },
            },
          ],
        },
      },
      effect: { kind: "double", attribute: "might", target: "self", duration: "thisCombat" },
    },
    {
      id: "doubleMightOnDefendOneOnOne",
      kind: "triggered",
      trigger: {
        event: "combatStarted",
        role: "defender",
        filter: { self: true },
        condition: {
          kind: "all",
          conditions: [
            {
              kind: "countAtLocation",
              filter: { type: "unit", controller: "friendly" },
              compare: { op: "eq", value: 1 },
            },
            {
              kind: "countAtLocation",
              filter: { type: "unit", controller: "enemy" },
              compare: { op: "eq", value: 1 },
            },
          ],
        },
      },
      effect: { kind: "double", attribute: "might", target: "self", duration: "thisCombat" },
    },
  ],
};
