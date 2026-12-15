import type { CardScript } from "../schema";

/** ":rb_exhaust:: Give a unit -1 Might this turn, to a minimum of 1 Might." */
export const ORB_OF_REGRET: CardScript = {
  name: "Orb of Regret",
  abilities: [
    {
      id: "giveMightMin",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          {
            kind: "giveMight",
            target: { bound: "unit" },
            amount: -1,
            duration: "thisTurn",
            min: 1,
          },
        ],
      },
    },
  ],
};
