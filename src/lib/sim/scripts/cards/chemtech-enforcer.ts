import type { CardScript } from "../schema";

/** "[Assault 2]. When you play me, discard 1." The discard is chosen by the player (423.1.a). */
export const CHEMTECH_ENFORCER: CardScript = {
  name: "Chemtech Enforcer",
  abilities: [
    {
      id: "onPlayDiscard",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "discard", amount: 1 },
    },
  ],
  keywords: [{ id: "assault", value: 2 }],
};
