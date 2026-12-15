import type { CardScript } from "../schema";

/**
 * "Choose a unit. If it's [Empowered], disempower it. Then kill it if it has
 * 3 :rb_might: or less.
 * [Flow] :rb_energy_4::rb_rune_order::rb_rune_order:"
 *
 * Disempowering an object that is not Empowered does nothing (443.1.a.1), so the `disempower`
 * step needs no condition of its own; the kill checks the Might after it.
 */
export const LACERATE: CardScript = {
  name: "Lacerate",
  abilities: [],
  keywords: [{ id: "flow", value: { energy: 4, power: ["order", "order"] } }],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "disempower", target: { bound: "unit" } },
      {
        kind: "if",
        condition: {
          kind: "count",
          filter: { type: "unit", in: { bound: "unit" }, might: { op: "lte", value: 3 } },
          compare: { op: "gte", value: 1 },
        },
        then: { kind: "kill", target: { bound: "unit" } },
      },
    ],
  },
};
