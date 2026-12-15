import type { CardScript } from "../schema";

/**
 * "[Legion] — When you play me, ready me. Other friendly units have +1 Might here."
 */
export const DARIUS_EXECUTIONER: CardScript = {
  name: "Darius - Executioner",
  abilities: [
    {
      id: "othersMight",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", location: "here", self: false },
          op: { kind: "modifyMight", amount: 1 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [
    {
      id: "legion",
      ability: {
        id: "legionReady",
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true } },
        effect: { kind: "ready", target: "self" },
      },
    },
  ],
};
