import type { CardScript } from "../schema";

/** "[Action]. Banish a friendly unit, then its owner plays it to their base, ignoring its cost." */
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
        who: { ownerOf: { bound: "banished" } },
        actor: { ownerOf: { bound: "banished" } },
        filter: { type: "unit", in: { bound: "banished" } },
        cost: { ignore: { all: true } },
        location: "base",
      },
    ],
  },
};
