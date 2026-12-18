import type { CardScript } from "../schema";

/**
 * "When a buffed unit you control would die, you may pay [rainbow] and exhaust
 * me to spend its buff and recall it exhausted instead. When you conquer,
 * ready me."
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
      cost: { power: ["A"], exhaustSelf: true },
      replaceWith: [
        {
          kind: "spendCounter",
          target: { bound: "event" },
          counter: "buff",
          amount: 1,
        },
        { kind: "recall", target: { bound: "event" } },
        { kind: "exhaust", target: { bound: "event" } },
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
