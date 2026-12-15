import type { CardScript } from "../schema";

/**
 * "I have all :rb_exhaust: abilities of all friendly legends, units, and
 * gear." A layer-3 effect grants Heimerdinger every printed activated ability
 * whose Base Cost has [E] from friendly legends, units and gear, excluding
 * himself.
 */
export const HEIMERDINGER_INVENTOR: CardScript = {
  name: "Heimerdinger - Inventor",
  abilities: [
    {
      id: "allFriendlyExhaustAbilities",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "grantActivatedAbilities",
            from: { type: ["legend", "unit", "gear"], controller: "friendly" },
            exhaust: true,
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
