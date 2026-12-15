import type { CardScript } from "../schema";

/** "Other friendly units here have [Assault].": Assault 1 granted by a passive layer (807, 801.3). */
export const CAPTAIN_FARRON: CardScript = {
  name: "Captain Farron",
  abilities: [
    {
      id: "hereAssault",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", location: "here", self: false },
          op: { kind: "grantKeyword", keyword: { id: "assault" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
