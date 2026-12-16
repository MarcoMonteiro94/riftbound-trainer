import type { CardScript } from "../schema";

/** "[Action]. Banish a friendly unit, then play it to base, ignoring its cost." */
export const PORTAL_RESCUE: CardScript = {
  name: "Portal Rescue",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "banish", target: { bound: "unit" }, bind: "banished" },
      {
        kind: "playCardFrom",
        from: "banishment",
        filter: { type: "unit", in: { bound: "banished" } },
        cost: { ignore: { all: true } },
        location: "base",
      },
    ],
  },
};
