import type { CardScript } from "../schema";

/**
 * "Your Mechs each have [Assault]. When I conquer, you may recycle another
 * friendly unit to play a Mech from your trash. Reduce its Energy cost by the
 * Might of the unit you recycled."
 */
export const RUMBLE_HOTHEADED: CardScript = {
  name: "Rumble - Hotheaded",
  abilities: [
    {
      id: "mechsAssault",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", tags: ["Mech"] },
          op: { kind: "grantKeyword", keyword: { id: "assault" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "onConquerRecyclePlayMech",
      kind: "triggered",
      trigger: {
        event: "scored",
        method: "conquer",
        filter: { self: true },
        condition: {
          kind: "count",
          filter: { type: "unit", tags: ["Mech"], zone: "trash", controller: "friendly" },
          compare: { op: "gte", value: 1 },
        },
      },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "unit", controller: "friendly", self: false },
              count: { exact: 1 },
              bind: "recycled",
            },
            {
              kind: "playCardFrom",
              from: "trash",
              filter: { type: "unit", tags: ["Mech"] },
              cost: {
                discount: {
                  component: "energy",
                  amount: { highestMightOf: { type: "unit", in: { bound: "recycled" } } },
                },
              },
            },
            { kind: "recycle", target: { bound: "recycled" } },
          ],
        },
      },
    },
  ],
};
