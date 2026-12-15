import type { CardScript } from "../schema";

/**
 * "[1], [E]: Attach a detached Equipment you control to a unit you control. /
 * [E]: Attach an attached Equipment you control to a unit you control."
 */
export const JAX_GRANDMASTER_AT_ARMS: CardScript = {
  name: "Jax - Grandmaster At Arms",
  abilities: [
    {
      id: "attachDetachedEquipment",
      kind: "activated",
      cost: { energy: 1, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: {
              type: "gear",
              controller: "friendly",
              tags: ["Equipment"],
              attached: false,
            },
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
    {
      id: "attachAttachedEquipment",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: {
              type: "gear",
              controller: "friendly",
              tags: ["Equipment"],
              attached: true,
            },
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
  ],
};
