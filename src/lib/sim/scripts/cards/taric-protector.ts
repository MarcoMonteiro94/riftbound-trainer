import type { CardScript } from "../schema";

/** "[Shield]. [Tank]. Other friendly units here have [Shield]." */
export const TARIC_PROTECTOR: CardScript = {
  name: "Taric - Protector",
  abilities: [
    {
      id: "hereFriendlyShield",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", location: "here", self: false },
          op: { kind: "grantKeyword", keyword: { id: "shield" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "shield" }, { id: "tank" }],
};
