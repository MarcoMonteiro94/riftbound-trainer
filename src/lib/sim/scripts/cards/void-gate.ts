import type { CardScript } from "../schema";

/**
 * "Spells and abilities affecting units here each deal 1 Bonus Damage." The Bonus Damage is
 * granted to the units at this battlefield (712–715): any Deal on them gets +1, whoever's it is,
 * for as long as the battlefield is in play. Nothing here is tied to a controller.
 */
export const VOID_GATE: CardScript = {
  name: "Void Gate",
  abilities: [
    {
      id: "hereBonusDamage",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", location: "here" },
          op: { kind: "bonusDamage", amount: 1 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
