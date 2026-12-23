import type { CardScript } from "../schema";

/**
 * "[Tank]. When I attack, you may play an Equipment with Energy cost no more
 * than [2], ignoring its cost. If you do, then do this: Attach it to me."
 */
export const RELL_MAGNETIC: CardScript = {
  name: "Rell - Magnetic",
  abilities: [
    {
      id: "onAttackPlayEquipment",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      optional: true,
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "playCardFrom",
            from: "hand",
            filter: { type: "gear", tags: ["Equipment"], cost: { op: "lte", value: 2 } },
            cost: { ignore: { all: true } },
            location: "base",
            bind: "equipment",
          },
          // "If you do, then do this": sem Equipment jogado não há Reflexive Trigger.
          {
            kind: "if",
            condition: {
              kind: "count",
              filter: { zone: "chain", in: { bound: "equipment" } },
              compare: { op: "gte", value: 1 },
            },
            then: {
              kind: "doThis",
              step: { kind: "attach", card: { bound: "equipment" }, to: "self" },
            },
          },
        ],
      },
    },
  ],
  keywords: [{ id: "tank" }],
};
