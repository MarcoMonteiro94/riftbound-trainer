import type { CardScript } from "../schema";

/** "If an opponent controls a stunned unit, I cost :rb_energy_2: less and enter ready." */
export const MONCH: CardScript = {
  name: "Monch",
  abilities: [
    {
      id: "costLessWithStunnedEnemy",
      kind: "passive",
      condition: {
        kind: "count",
        filter: { type: "unit", controller: "enemy", stunned: true },
        compare: { op: "gte", value: 1 },
      },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyCost", discount: { amount: 2 } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "enterReadyWithStunnedEnemy",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      condition: {
        kind: "count",
        filter: { type: "unit", controller: "enemy", stunned: true },
        compare: { op: "gte", value: 1 },
      },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
  ],
};
