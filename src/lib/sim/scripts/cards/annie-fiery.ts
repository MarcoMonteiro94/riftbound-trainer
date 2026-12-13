import type { CardScript } from "../schema";

/**
 * "Your spells and abilities deal 1 Bonus Damage.": a passive that gives its controller
 * Bonus Damage (712–715). The engine adds it to each Deal of a spell or ability, to each
 * target on its own; Combat Damage is not a Deal and takes none.
 */
export const ANNIE_FIERY: CardScript = {
  name: "Annie - Fiery",
  abilities: [
    {
      id: "bonusDamage",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "bonusDamage", amount: 1 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
