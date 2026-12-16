import type { CardScript } from "../schema";

/**
 * ":rb_rune_calm:: [Action] — Choose a unit you control. Move me to its location
 * and it to my original location. If it's equipped, you may attach one of its
 * Equipment to me. Use only once per turn."
 */
export const AZIR_ASCENDANT: CardScript = {
  name: "Azir - Ascendant",
  abilities: [
    {
      id: "swapLocationsMaybeAttachEquipment",
      kind: "activated",
      keywords: [{ id: "action" }],
      limit: { per: "turn", times: 1 },
      cost: { power: ["calm"] },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          {
            kind: "move",
            units: "self",
            to: { locationOf: { bound: "unit" } },
            bindFrom: "origin",
          },
          { kind: "move", units: { bound: "unit" }, to: { boundLocation: "origin" } },
          {
            kind: "if",
            condition: {
              kind: "count",
              filter: { type: "gear", tags: ["Equipment"], attachedTo: { bound: "unit" } },
              compare: { op: "gte", value: 1 },
            },
            then: {
              kind: "may",
              step: {
                kind: "sequence",
                steps: [
                  {
                    kind: "choose",
                    when: "resolution",
                    filter: { type: "gear", tags: ["Equipment"], attachedTo: { bound: "unit" } },
                    count: { exact: 1 },
                    bind: "equipment",
                  },
                  { kind: "attach", card: { bound: "equipment" }, to: "self" },
                ],
              },
            },
          },
        ],
      },
    },
  ],
};
