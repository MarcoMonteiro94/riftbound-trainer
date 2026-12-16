import type { CardScript } from "../schema";

/**
 * "Ready a unit. When you play a card with Energy cost :rb_energy_7: or more,
 * you may play this from your trash for :rb_energy_1::rb_rune_fury::rb_rune_fury:.
 * Then banish this."
 */
export const FORBIDDEN_TECHNIQUE: CardScript = {
  name: "Forbidden Technique",
  abilities: [
    {
      id: "playFromTrashOnExpensiveCard",
      kind: "triggered",
      zone: "trash",
      optional: true,
      cost: { energy: 1, power: ["fury", "fury"] },
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { cost: { op: "gte", value: 7 } },
      },
      effect: {
        kind: "playCardFrom",
        from: "trash",
        filter: { type: "spell", self: true },
        cost: { ignore: { all: true } },
        afterPlay: "banish",
      },
    },
  ],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "ready", target: { bound: "unit" } },
    ],
  },
};
