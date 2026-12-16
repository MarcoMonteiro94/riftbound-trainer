import type { CardScript } from "../schema";

/**
 * "Choose an occupied enemy battlefield. Play three 1 :rb_might: Recruit unit
 * tokens there."
 */
export const RALLY_FOR_WAR: CardScript = {
  name: "Rally for War",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "battlefield", controller: "enemy", occupied: true },
        count: { exact: 1 },
        bind: "field",
      },
      {
        kind: "playToken",
        token: "Recruit",
        count: 3,
        location: { bound: "field" },
      },
    ],
  },
};
