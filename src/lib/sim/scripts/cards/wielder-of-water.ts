import type { CardScript } from "../schema";

/** "While I'm attacking or defending alone, I have +2 Might." */
export const WIELDER_OF_WATER: CardScript = {
  name: "Wielder of Water",
  abilities: [
    {
      id: "aloneInCombatMight",
      kind: "passive",
      condition: { kind: "source", filter: { inCombat: true, alone: true } },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyMight", amount: 2 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
