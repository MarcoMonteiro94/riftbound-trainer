import type { CardScript } from "../schema";

/** "I enter ready. When I attack, kill all damaged enemy units here." */
export const WARWICK_HUNTER: CardScript = {
  name: "Warwick - Hunter",
  abilities: [
    {
      id: "enterReady",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
    {
      id: "onAttackKillDamaged",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      effect: {
        kind: "kill",
        target: { type: "unit", controller: "enemy", location: "here", damaged: true },
      },
    },
  ],
};
