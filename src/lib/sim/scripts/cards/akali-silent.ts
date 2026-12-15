import type { CardScript } from "../schema";

/**
 * "I can't be chosen by enemy spells and abilities unless I'm in combat.
 * When I move to a battlefield, give me +2 Might this turn."
 */
export const AKALI_SILENT: CardScript = {
  name: "Akali - Silent",
  abilities: [
    {
      id: "shroudUnlessInCombat",
      kind: "passive",
      condition: {
        kind: "not",
        condition: { kind: "source", filter: { inCombat: true } },
      },
      effects: [
        {
          affects: "self",
          op: { kind: "untargetable", by: "enemy" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "moveBonus",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true, location: "battlefield" } },
      effect: { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
    },
  ],
};
