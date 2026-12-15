import type { CardScript } from "../schema";

/** "While you have another unit here, I have +1 Might." */
export const TRUSTY_RAMHOUND: CardScript = {
  name: "Trusty Ramhound",
  abilities: [
    {
      id: "mightWithAnotherUnitHere",
      kind: "passive",
      condition: {
        kind: "count",
        filter: { type: "unit", controller: "friendly", location: "here", self: false },
        compare: { op: "gte", value: 1 },
      },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyMight", amount: 1 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
