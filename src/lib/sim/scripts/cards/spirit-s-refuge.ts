import type { CardScript } from "../schema";

/**
 * "When you play this, buff a friendly unit.
 * Friendly buffed units have [Deflect] if they didn't already."
 */
export const SPIRITS_REFUGE: CardScript = {
  name: "Spirit's Refuge",
  abilities: [
    {
      id: "onPlayBuffFriendlyUnit",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "buff", target: { bound: "unit" } },
        ],
      },
    },
    {
      id: "buffedFriendlyUnitsDeflectIfMissing",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", buffed: true },
          op: { kind: "grantKeyword", keyword: { id: "deflect" }, onlyIfMissing: true },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
