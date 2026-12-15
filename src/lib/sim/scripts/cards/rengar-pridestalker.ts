import type { CardScript } from "../schema";

/** "When you play a unit, give a unit +1 :rb_might: this turn." */
export const RENGAR_PRIESTALKER: CardScript = {
  name: "Rengar - Pridestalker",
  abilities: [
    {
      id: "onPlayUnitGiveMight",
      kind: "triggered",
      trigger: { event: "cardPlayed", player: "you", filter: { type: "unit" } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          { kind: "giveMight", target: { bound: "unit" }, amount: 1, duration: "thisTurn" },
        ],
      },
    },
  ],
};
