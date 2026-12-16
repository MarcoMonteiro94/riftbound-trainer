import type { CardScript } from "../schema";

/**
 * "[Hidden]. I have +1 Might for each other unit you control here with my name.
 * Your deck can have any number of cards named Spiderling."
 */
export const SPIDERLING: CardScript = {
  name: "Spiderling",
  abilities: [
    {
      id: "mightPerOtherSpiderlingHere",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "modifyMight",
            amount: {
              countOf: {
                type: "unit",
                controller: "friendly",
                sameName: true,
                self: false,
                location: "here",
              },
            },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "hidden" }],
  anyNumberOfCopies: true,
};
