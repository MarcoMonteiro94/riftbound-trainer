import type { CardScript } from "../schema";

/**
 * "[Assault]. [Tank]. When I attack, you may move a unit you control to my
 * battlefield."
 */
export const JARVAN_IV_ROYAL_HEIR: CardScript = {
  name: "Jarvan IV - Royal Heir",
  abilities: [
    {
      id: "onAttackMoveFriendly",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "unit", controller: "friendly" },
              count: { exact: 1 },
              bind: "unit",
            },
            { kind: "move", units: { bound: "unit" }, to: "here" },
          ],
        },
      },
    },
  ],
  keywords: [{ id: "assault" }, { id: "tank" }],
};
