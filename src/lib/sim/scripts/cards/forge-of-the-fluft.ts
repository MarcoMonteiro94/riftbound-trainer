import type { CardScript } from "../schema";

/**
 * "While you control this battlefield, friendly legends have
 * \":rb_exhaust:: Attach an Equipment you control to a unit you control.\""
 * A passive grants an activated ability to every friendly legend; the legend
 * pays `exhaustSelf` as its base cost and chooses the Equipment and unit.
 */
export const FORGE_OF_THE_FLUFT: CardScript = {
  name: "Forge of the Fluft",
  abilities: [
    {
      id: "friendlyLegendsAttachEquipment",
      kind: "passive",
      condition: {
        kind: "source",
        filter: { type: "battlefield", controller: "friendly" },
      },
      effects: [
        {
          affects: { type: "legend", controller: "friendly" },
          op: {
            kind: "grantAbility",
            ability: {
              id: "attachEquipment",
              kind: "activated",
              cost: { exhaustSelf: true },
              effect: {
                kind: "sequence",
                steps: [
                  {
                    kind: "choose",
                    filter: { type: "gear", controller: "friendly", tags: ["Equipment"] },
                    count: { exact: 1 },
                    bind: "equipment",
                  },
                  {
                    kind: "choose",
                    filter: { type: "unit", controller: "friendly" },
                    count: { exact: 1 },
                    bind: "unit",
                  },
                  { kind: "attach", card: { bound: "equipment" }, to: { bound: "unit" } },
                ],
              },
            },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
