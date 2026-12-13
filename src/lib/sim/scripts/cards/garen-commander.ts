import type { CardScript } from "../schema";

/**
 * "Other friendly units have +1 Might here.": a passive Might layer over the friendly
 * units at the same Location as the source (359.3.f.1), never the source itself.
 */
export const GAREN_COMMANDER: CardScript = {
  name: "Garen - Commander",
  abilities: [
    {
      id: "commandersMight",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", location: "here", self: false },
          op: { kind: "modifyMight", amount: 1 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
