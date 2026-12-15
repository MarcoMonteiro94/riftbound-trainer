import type { CardScript } from "../schema";

/**
 * "As you play me, add the Baron Pit battlefield token to the board if it's
 * not there already. If you do, I enter there. I can't be chosen by enemy
 * spells and abilities. Other friendly units have +2 Might."
 */
export const BARON_NASHOR: CardScript = {
  name: "Baron Nashor",
  abilities: [
    {
      id: "enterBaronPit",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", addBattlefield: "Baron Pit" }],
    },
    {
      id: "shroud",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "untargetable", by: "enemy" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "otherFriendlyPlusTwo",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", not: { self: true } },
          op: { kind: "modifyMight", amount: 2 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
