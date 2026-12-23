import type { CardScript } from "../schema";

/**
 * "[Deploy]. When you play this, you may kill another friendly unit or gear to
 * draw 1. Friendly [Deathknell] effects here trigger an additional time."
 * 359.3.e.14.b: the draw is linked to the kill ("to draw 1"), so a death
 * replaced by another one (Guardian Angel) draws nothing.
 */
export const DETONATION_AMPLIFIER: CardScript = {
  name: "Detonation Amplifier",
  abilities: [
    {
      id: "extraDeathknellHere",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "additionalTrigger", keyword: "deathknell", at: "here" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "onPlayMayKillToDraw",
      kind: "triggered",
      optional: true,
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: {
          kind: "count",
          filter: { type: ["unit", "gear"], controller: "friendly", not: { self: true } },
          compare: { op: "gte", value: 1 },
        },
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: ["unit", "gear"], controller: "friendly", not: { self: true } },
            count: { exact: 1 },
            bind: "sacrificed",
          },
          { kind: "kill", target: { bound: "sacrificed" } },
          { kind: "ifYouDid", then: { kind: "draw", amount: 1 } },
        ],
      },
    },
  ],
  keywords: [{ id: "deploy" }],
};
