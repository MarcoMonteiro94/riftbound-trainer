import type { CardScript } from "../schema";

/**
 * "[Deploy]. Friendly units here have [Assault]."
 */
export const BANNER_OF_CONQUEST: CardScript = {
  name: "Banner of Conquest",
  abilities: [
    {
      id: "hereFriendlyAssault",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", location: "here" },
          op: { kind: "grantKeyword", keyword: { id: "assault" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "deploy" }],
};
