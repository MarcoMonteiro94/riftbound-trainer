import type { CardScript } from "../schema";

/**
 * "When you attach an Equipment to me, choose one that hasn't been chosen this
 * turn — • Ready 2 runes. • Channel 1 rune exhausted. • Buff a friendly unit."
 * The trigger is the `attached` event with `attachFilter` for Equipment (Equip,
 * Quick-Draw, attach step, Weaponmaster); the modes are tracked per turn
 * (`chooseMode` with `excludeChosenThisTurn`).
 */
export const APHELIOS_EXALTED: CardScript = {
  name: "Aphelios - Exalted",
  abilities: [
    {
      id: "onEquipmentAttachedChooseMode",
      kind: "triggered",
      trigger: {
        event: "attached",
        filter: { self: true },
        attachFilter: { tags: ["Equipment"] },
      },
      effect: {
        kind: "chooseMode",
        count: 1,
        excludeChosenThisTurn: true,
        modes: [
          {
            kind: "sequence",
            steps: [
              {
                kind: "choose",
                filter: { type: "rune", controller: "friendly", exhausted: true },
                count: { upTo: 2 },
                bind: "runes",
              },
              { kind: "ready", target: { bound: "runes" } },
            ],
          },
          { kind: "channel", amount: 1, exhausted: true },
          {
            kind: "sequence",
            steps: [
              {
                kind: "choose",
                filter: { type: "unit", controller: "friendly" },
                count: { exact: 1 },
                bind: "unit",
              },
              { kind: "buff", target: { bound: "unit" } },
            ],
          },
        ],
      },
    },
  ],
};
