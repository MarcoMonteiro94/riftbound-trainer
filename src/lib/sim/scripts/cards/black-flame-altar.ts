import type { CardScript } from "../schema";

/**
 * "Units here with [Temporary] have [Shield]. (+1 :rb_might: while they're
 * defenders.)" A passive keyword grant at this battlefield (layer 3).
 */
export const BLACK_FLAME_ALTAR: CardScript = {
  name: "Black Flame Altar",
  abilities: [
    {
      id: "temporaryHereShield",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", location: "here", keyword: "temporary" },
          op: { kind: "grantKeyword", keyword: { id: "shield" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
