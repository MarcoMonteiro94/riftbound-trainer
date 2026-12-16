import type { CardScript } from "../schema";

/**
 * "[Deploy]. While you or an ally control this battlefield, that player may
 * hide an additional card here."
 */
export const BUSHWHACK_TRAP: CardScript = {
  name: "Bushwhack Trap",
  abilities: [
    {
      id: "extraHideHere",
      kind: "passive",
      condition: {
        kind: "count",
        filter: { type: "battlefield", controller: "friendly", atSourceBattlefield: true },
        compare: { op: "gte", value: 1 },
      },
      effects: [
        {
          affects: { type: "battlefield", atSourceBattlefield: true },
          op: { kind: "hideLimit", amount: 1 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "deploy" }],
};
