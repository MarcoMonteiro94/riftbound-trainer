import type { CardScript } from "../schema";

/**
 * "I have +1 :rb_might: for each of your units with [Temporary] at my
 * battlefield."
 */
export const PETAL_PIXIE: CardScript = {
  name: "Petal Pixie",
  abilities: [
    {
      id: "mightPerTemporaryHere",
      kind: "passive",
      condition: { kind: "source", filter: { type: "unit", location: "battlefield" } },
      effects: [
        {
          affects: "self",
          op: {
            kind: "modifyMight",
            amount: {
              countOf: {
                type: "unit",
                controller: "friendly",
                keyword: "temporary",
                location: "here",
              },
            },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
