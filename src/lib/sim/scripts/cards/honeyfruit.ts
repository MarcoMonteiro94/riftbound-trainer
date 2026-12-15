import type { CardScript } from "../schema";

/**
 * "This enters exhausted.
 * [Reaction][>] :rb_exhaust:: [Add] :rb_rune_rainbow:.
 * [Level 6][>] [>>][Reaction][>] :rb_exhaust:: [Add] :rb_energy_1::rb_rune_rainbow:.
 * (Use this ability only while you have 6+ XP.)"
 */
export const HONEYFRUIT: CardScript = {
  name: "Honeyfruit",
  abilities: [
    {
      id: "enterExhausted",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: true }],
    },
    {
      id: "addRainbow",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { exhaustSelf: true },
      effect: { kind: "add", power: ["A"] },
    },
    {
      id: "level6Add",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      condition: { kind: "xp", whose: "you", compare: { op: "gte", value: 6 } },
      cost: { exhaustSelf: true },
      effect: { kind: "add", energy: 1, universal: 1 },
    },
  ],
};
