import type { CardScript } from "../schema";

const buffFriendlyUnit = {
  kind: "sequence" as const,
  steps: [
    {
      kind: "choose" as const,
      filter: { type: "unit" as const, controller: "friendly" as const },
      count: { exact: 1 },
      bind: "unit",
    },
    { kind: "buff" as const, target: { bound: "unit" } },
  ],
};

/**
 * "[Deploy]. When you play this or when you conquer here, [Buff] a friendly
 * unit."
 */
export const PILLAGED_ARMORY: CardScript = {
  name: "Pillaged Armory",
  abilities: [
    {
      id: "onPlayBuffFriendly",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: buffFriendlyUnit,
    },
    {
      id: "onConquerHereBuffFriendly",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      effect: buffFriendlyUnit,
    },
  ],
  keywords: [{ id: "deploy" }],
};
