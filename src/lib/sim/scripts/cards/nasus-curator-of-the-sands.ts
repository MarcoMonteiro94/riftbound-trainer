import type { CardScript } from "../schema";

const readyUpToTwoRunes = {
  kind: "sequence" as const,
  steps: [
    {
      kind: "choose" as const,
      filter: { type: "rune" as const, controller: "friendly" as const, exhausted: true },
      count: { upTo: 2 },
      bind: "runes",
    },
    { kind: "ready" as const, target: { bound: "runes" } },
  ],
};

/**
 * "When you play a unit, gear, or activated ability with Energy cost 7 or
 * more, you may exhaust me to ready up to 2 runes."
 *
 * The card play filters the printed Energy cost (`filter.cost`); the activated
 * ability filters its own Base Cost Energy (`trigger.abilityCost`). Both are
 * optional and pay `exhaustSelf` as their base cost.
 */
export const NASUS_CURATOR_OF_THE_SANDS: CardScript = {
  name: "Nasus - Curator of the Sands",
  abilities: [
    {
      id: "onPlayExpensiveCard",
      kind: "triggered",
      optional: true,
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { type: ["unit", "gear"], cost: { op: "gte", value: 7 } },
      },
      cost: { exhaustSelf: true },
      effect: readyUpToTwoRunes,
    },
    {
      id: "onActivatedExpensiveAbility",
      kind: "triggered",
      optional: true,
      trigger: {
        event: "abilityActivated",
        player: "you",
        abilityCost: { op: "gte", value: 7 },
      },
      cost: { exhaustSelf: true },
      effect: readyUpToTwoRunes,
    },
  ],
};
