import type { CardScript } from "../schema";

/** "While you have 8+ runes, I have +4 Might." A Might layer while the condition holds (364.3.a). */
export const MASTER_YI_MEDITATIVE: CardScript = {
  name: "Master Yi - Meditative",
  abilities: [
    {
      id: "eightRunesMight",
      kind: "passive",
      condition: {
        kind: "count",
        filter: { type: "rune", controller: "friendly" },
        compare: { op: "gte", value: 8 },
      },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyMight", amount: 4 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
