import type { CardScript } from "../schema";

/**
 * "[Tank]. I get +1 :rb_might: for each buffed friendly unit at my
 * battlefield."
 */
export const SETT_KINGPIN: CardScript = {
  name: "Sett - Kingpin",
  keywords: [{ id: "tank" }],
  abilities: [
    {
      id: "mightPerBuffedUnitHere",
      kind: "passive",
      condition: { kind: "source", filter: { type: "unit", location: "battlefield" } },
      effects: [
        {
          affects: "self",
          op: {
            kind: "modifyMight",
            amount: {
              countOf: { type: "unit", controller: "friendly", buffed: true, location: "here" },
            },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
