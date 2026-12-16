import type { CardScript } from "../schema";

/**
 * "[Hidden]. I have [Shield 3] while I'm at a battlefield with exactly one
 * other unit you control."
 */
export const DISCIPLE_OF_SHEN: CardScript = {
  name: "Disciple of Shen",
  abilities: [
    {
      id: "shieldWithOneOtherUnitAtBattlefield",
      kind: "passive",
      condition: {
        kind: "all",
        conditions: [
          { kind: "source", filter: { type: "unit", location: "battlefield" } },
          {
            kind: "count",
            filter: { type: "unit", controller: "friendly", location: "here", self: false },
            compare: { op: "eq", value: 1 },
          },
        ],
      },
      effects: [
        {
          affects: "self",
          op: { kind: "grantKeyword", keyword: { id: "shield", value: 3 } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "hidden" }],
};
