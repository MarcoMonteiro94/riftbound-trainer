export * from "../lot-336/helpers";

import type { CardDefinition } from "@/lib/sim/engine";

export const unitDef = (
  id: string,
  might: number,
  extra: Partial<CardDefinition> = {},
): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
  ...extra,
});

export const spellDef = (
  id: string,
  effect: NonNullable<CardDefinition["effect"]>,
  extra: Partial<CardDefinition> = {},
): CardDefinition => ({
  id,
  name: id,
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect,
  ...extra,
});
