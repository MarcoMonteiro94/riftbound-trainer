import type { CardScript } from "../schema";

/** "I have [Assault] equal to the number of gear you control." */
export const REPAIR_SPECIALIST: CardScript = {
  name: "Repair Specialist",
  abilities: [
    {
      id: "assaultPerGear",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "grantKeyword",
            keyword: {
              id: "assault",
              value: { countOf: { type: "gear", controller: "friendly" } },
            },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
