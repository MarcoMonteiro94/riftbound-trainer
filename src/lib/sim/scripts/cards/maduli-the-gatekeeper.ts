import type { CardScript } from "../schema";

/**
 * "I can't be readied.
 * :rb_rune_chaos:: Move me to an occupied enemy battlefield if my Might is
 * greater than the total Might of enemy units there."
 */
export const MADULI_THE_GATEKEEPER: CardScript = {
  name: "Maduli the Gatekeeper",
  abilities: [
    {
      id: "cannotBeReadied",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "restriction", action: "ready" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "moveToWeakerEnemyBattlefield",
      kind: "activated",
      cost: { power: ["chaos"] },
      effect: {
        kind: "move",
        units: "self",
        to: "chosen",
        filter: {
          type: "battlefield",
          controller: "enemy",
          occupied: true,
          totalMightBelowSource: "enemy",
        },
      },
    },
  ],
};
