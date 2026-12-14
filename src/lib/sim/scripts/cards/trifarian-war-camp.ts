import type { CardScript } from "../schema";

/**
 * "Units here have +1 Might." Both sides' units at this battlefield, attackers included: a
 * Might layer (479), not a stored effect, so it turns on and off with the battlefield's board.
 */
export const TRIFARIAN_WAR_CAMP: CardScript = {
  name: "Trifarian War Camp",
  abilities: [
    {
      id: "hereMight",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", location: "here" },
          op: { kind: "modifyMight", amount: 1 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
