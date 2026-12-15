import type { CardScript } from "../schema";

/** "Return any number of enemy Order units with total Might 5 or less to their owners' hands." */
export const DECREE_OF_DISCORD: CardScript = {
  name: "Decree of Discord",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy", domain: "order" },
        count: "anyNumber",
        maxTotalMight: 5,
        bind: "units",
      },
      { kind: "returnToHand", target: { bound: "units" } },
    ],
  },
};
