import type { CardScript } from "../schema";

/**
 * "I enter ready. [Assault]. [Action] Discard 1, :rb_energy_1: :rb_rune_fury::
 * Banish me, then play me to your base, ignoring my cost."
 */
export const EKKO_REVOLUTIONARY: CardScript = {
  name: "Ekko - Revolutionary",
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
      id: "banishAndReplay",
      kind: "activated",
      keywords: [{ id: "action" }],
      cost: { discard: { count: 1 }, energy: 1, power: ["fury"] },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "banish", target: "self", bind: "me" },
          {
            kind: "playCardFrom",
            from: "banishment",
            filter: { type: "unit", in: { bound: "me" } },
            cost: { ignore: { all: true } },
            location: "base",
          },
        ],
      },
    },
  ],
  keywords: [{ id: "assault" }],
};
