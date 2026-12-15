import type { CardScript } from "../schema";

/** "[Hidden]. When you play me, give a unit -2 Might this turn, to a minimum of 1 Might." */
export const BLASTCONE_FAE: CardScript = {
  name: "Blastcone Fae",
  abilities: [
    {
      id: "onPlayGiveMightMin",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          {
            kind: "giveMight",
            target: { bound: "unit" },
            amount: -2,
            duration: "thisTurn",
            min: 1,
          },
        ],
      },
    },
  ],
  keywords: [{ id: "hidden" }],
};
