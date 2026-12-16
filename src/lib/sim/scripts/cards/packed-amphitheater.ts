import type { CardScript } from "../schema";

/** "Champion units here have +1 Might." */
export const PACKED_AMPHITHEATER: CardScript = {
  name: "Packed Amphitheater",
  abilities: [
    {
      id: "championsHerePlusOne",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", supertype: "champion", location: "here" },
          op: { kind: "modifyMight", amount: 1 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
