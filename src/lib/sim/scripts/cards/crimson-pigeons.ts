import type { CardScript } from "../schema";

/** "I have +2 :rb_might: while I'm attacking with another unit." */
export const CRIMSON_PIGEONS: CardScript = {
  name: "Crimson Pigeons",
  abilities: [
    {
      id: "attackingWithAnotherMight",
      kind: "passive",
      condition: {
        kind: "all",
        conditions: [
          { kind: "source", filter: { type: "unit", attacking: true } },
          {
            kind: "count",
            filter: { type: "unit", controller: "friendly", attacking: true, self: false },
            compare: { op: "gte", value: 1 },
          },
        ],
      },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyMight", amount: 2 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
