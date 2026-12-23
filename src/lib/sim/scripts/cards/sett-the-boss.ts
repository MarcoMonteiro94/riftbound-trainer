import type { CardScript } from "../schema";

/**
 * "If a buffed unit you control would die, you may pay [C], exhaust me, and
 * spend its buff to heal it, exhaust it, and recall it instead. When you
 * conquer, ready me." (errata oficial; o catálogo ainda traz o texto antigo)
 */
export const SETT_THE_BOSS: CardScript = {
  name: "Sett - The Boss",
  abilities: [
    {
      id: "payToRecallBuffedUnit",
      kind: "replacement",
      event: "kill",
      filter: { type: "unit", controller: "friendly", buffed: true },
      mode: "instead",
      may: true,
      cost: { power: ["C"], exhaustSelf: true },
      replaceWith: [
        {
          kind: "spendCounter",
          target: { bound: "event" },
          counter: "buff",
          amount: 1,
        },
        { kind: "heal", target: { bound: "event" } },
        { kind: "exhaust", target: { bound: "event" } },
        { kind: "recall", target: { bound: "event" } },
      ],
    },
    {
      id: "onConquerReadyMe",
      kind: "triggered",
      printedLine: 1,
      trigger: { event: "scored", method: "conquer", player: "you" },
      effect: { kind: "ready", target: "self" },
    },
  ],
};
