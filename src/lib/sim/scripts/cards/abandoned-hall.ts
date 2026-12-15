import type { CardScript } from "../schema";

/**
 * "When a player plays a spell, they may give a unit they control here +1
 * :rb_might: this turn." The event player chooses and acts for their own
 * units, not the battlefield's controller.
 */
export const ABANDONED_HALL: CardScript = {
  name: "Abandoned Hall",
  abilities: [
    {
      id: "onSpellPlayedMayBuffUnit",
      kind: "triggered",
      actor: "eventPlayer",
      optional: true,
      trigger: { event: "cardPlayed", filter: { type: "spell" } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly", location: "here" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "giveMight", target: { bound: "unit" }, amount: 1, duration: "thisTurn" },
        ],
      },
    },
  ],
};
