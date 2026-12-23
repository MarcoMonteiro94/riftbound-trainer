import type { CardScript } from "../schema";

/**
 * "When you play me, play a Bomb gear token to a battlefield.
 * Abilities of friendly gear deal 1 Bonus damage."
 */
export const ZIGGS_SHORT_FUSED: CardScript = {
  name: "Ziggs - Short-Fused",
  abilities: [
    {
      id: "onPlayBomb",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "playToken", token: "Bomb", count: 1, location: "chosenBattlefield" },
    },
    {
      id: "gearAbilityBonusDamage",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "bonusDamage", amount: 1, sourceKind: "gearAbility" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
