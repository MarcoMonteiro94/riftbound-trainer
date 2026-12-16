import type { CardScript } from "../schema";

/**
 * "When you play me or when I attack, you may discard 1 to kill a unit or
 * gear."
 */
const killWithDiscard = {
  id: "killWithDiscard",
  kind: "triggered" as const,
  optional: true as const,
  cost: { discard: { count: 1 } },
  effect: {
    kind: "sequence" as const,
    steps: [
      {
        kind: "choose" as const,
        filter: { type: ["unit", "gear"] as const },
        count: { exact: 1 } as const,
        bind: "target",
      },
      { kind: "kill" as const, target: { bound: "target" } },
    ],
  },
};

export const MORDEKAISER_DOMINATING: CardScript = {
  name: "Mordekaiser - Dominating",
  abilities: [
    {
      ...killWithDiscard,
      id: "onPlayKill",
      trigger: { event: "cardPlayed", filter: { self: true } },
    },
    {
      ...killWithDiscard,
      id: "onAttackKill",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
    },
  ],
};
