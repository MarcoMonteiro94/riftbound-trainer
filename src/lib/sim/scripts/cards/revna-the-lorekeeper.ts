import type { CardScript } from "../schema";

/**
 * "[Ganking]. When you play a spell, if you spent [4] or more, ready me."
 * The trigger's `paidCost` filter reads the Energy actually paid for the spell.
 */
export const REVNA_THE_LOREKEEPER: CardScript = {
  name: "Revna the Lorekeeper",
  abilities: [
    {
      id: "expensiveSpellReadyMe",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { type: "spell", paidCost: { op: "gte", value: 4 } },
      },
      effect: { kind: "ready", target: "self" },
    },
  ],
  keywords: [{ id: "ganking" }],
};
