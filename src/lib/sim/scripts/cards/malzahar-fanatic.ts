import type { CardScript } from "../schema";

/**
 * "Kill a friendly unit or gear, :rb_exhaust:: [Action] — [Add]
 * :rb_rune_rainbow::rb_rune_rainbow:."
 */
export const MALZAHAR_FANATIC: CardScript = {
  name: "Malzahar - Fanatic",
  abilities: [
    {
      id: "killExhaustAddTwo",
      kind: "activated",
      keywords: [{ id: "action" }],
      cost: {
        kill: { filter: { type: ["unit", "gear"], controller: "friendly" } },
        exhaustSelf: true,
      },
      effect: { kind: "add", power: ["A", "A"] },
    },
  ],
};
