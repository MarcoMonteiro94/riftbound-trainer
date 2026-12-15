import type { CardScript } from "../schema";

/**
 * "[Equip] [1][order]. As this is attached to a unit, choose another friendly
 * unit. The equipped unit becomes a copy of that unit for as long as this is
 * attached to it."
 *
 * The attached trigger runs from the Equipment's own Rules Text on the
 * `attached` event; the copy is a `copyTraits` with `whileSourceAttached`, so
 * detaching restores the equipped unit's definition.
 */
export const SHADY_SPECTACLES: CardScript = {
  name: "Shady Spectacles",
  abilities: [
    {
      id: "becomeCopyWithEquipped",
      kind: "triggered",
      trigger: { event: "attached", attachFilter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: {
              type: "unit",
              controller: "friendly",
              not: { in: { bound: "it" } },
            },
            count: { exact: 1 },
            bind: "unit",
          },
          {
            kind: "copyTraits",
            target: { bound: "it" },
            from: { bound: "unit" },
            duration: "whileSourceAttached",
          },
        ],
      },
    },
  ],
  keywords: [{ id: "equip", value: { energy: 1, power: ["order"] } }],
};
