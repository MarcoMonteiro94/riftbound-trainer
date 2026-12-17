import type { CardScript } from "../schema";

/** "[Equip] [1][body]." */
// Effect Text (136) da unidade equipada: When I conquer, channel 1 rune exhausted.
export const BONESHIVER: CardScript = {
  name: "Boneshiver",
  abilities: [],
  keywords: [{ id: "equip", value: { energy: 1, power: ["body"] } }],
  effectText: [
    {
      id: "attachedConquerChannel",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: { kind: "channel", amount: 1, exhausted: true },
    },
  ],
};
