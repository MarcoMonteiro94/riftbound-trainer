import type { CardScript } from "../schema";

/**
 * "When I conquer after an attack, if you assigned 5 or more excess damage to
 * enemy units, you score 1 point." The `attacker` condition reads the ongoing
 * Combat's attacker (the conquer happens in its Resolution Step), and
 * `excessDamageAssigned` reads the excess of that Combat.
 */
export const TRYNDAMERE_BARBARIAN: CardScript = {
  name: "Tryndamere - Barbarian",
  abilities: [
    {
      id: "onAttackConquerExcessScore",
      kind: "triggered",
      trigger: {
        event: "scored",
        method: "conquer",
        filter: { self: true },
        condition: {
          kind: "all",
          conditions: [
            { kind: "attacker" },
            {
              kind: "excessDamageAssigned",
              whose: "you",
              compare: { op: "gte", value: 5 },
            },
          ],
        },
      },
      effect: { kind: "gainPoint", amount: 1 },
    },
  ],
};
