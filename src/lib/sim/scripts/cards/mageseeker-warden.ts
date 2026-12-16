import type { CardScript } from "../schema";

/**
 * "While I'm at a battlefield, opponents can only play units to their base.
 * While I'm at a battlefield, spells and abilities can't ready enemy units and
 * gear."
 */
export const MAGESEEKER_WARDEN: CardScript = {
  name: "Mageseeker Warden",
  abilities: [
    {
      id: "opponentsUnitsToBase",
      kind: "passive",
      condition: { kind: "source", filter: { location: "battlefield" } },
      effects: [
        {
          affects: { player: "opponent" },
          op: { kind: "restriction", action: "playUnitToBattlefield" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "noReadyEnemyUnitsAndGearByEffects",
      kind: "passive",
      condition: { kind: "source", filter: { location: "battlefield" } },
      effects: [
        {
          affects: { type: ["unit", "gear"], controller: "enemy" },
          op: { kind: "restriction", action: "ready", sourceType: "spellOrAbility" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
