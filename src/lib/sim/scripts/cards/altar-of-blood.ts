import type { CardScript } from "../schema";

/**
 * "If a unit here would die during combat, its controller may pay
 * [rainbow][rainbow][rainbow] to heal it, exhaust it, and recall it instead."
 * The affected unit's controller pays and chooses, not the battlefield's owner.
 */
export const ALTAR_OF_BLOOD: CardScript = {
  name: "Altar of Blood",
  abilities: [
    {
      id: "payToRecallDyingUnit",
      kind: "replacement",
      event: "kill",
      filter: { type: "unit", location: "here" },
      condition: { kind: "combat" },
      mode: "instead",
      may: true,
      paidBy: "affected",
      cost: { power: ["A", "A", "A"] },
      replaceWith: [
        { kind: "heal", target: { bound: "event" } },
        { kind: "exhaust", target: { bound: "event" } },
        { kind: "recall", target: { bound: "event" } },
      ],
    },
  ],
};
