import type { CardScript } from "../schema";

/**
 * "Move an enemy unit.
 * [Level 6][>] [Stun] an enemy unit."
 * The second target only exists at 6+ XP (the `choose.condition` keeps it out
 * of the play's choices below 6).
 */
export const SKYWARD_STRIKE: CardScript = {
  name: "Skyward Strike",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "move", units: { bound: "target" }, to: "chosen" },
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "stunned",
        condition: { kind: "xp", whose: "you", compare: { op: "gte", value: 6 } },
      },
      { kind: "stun", target: { bound: "stunned" } },
    ],
  },
};
