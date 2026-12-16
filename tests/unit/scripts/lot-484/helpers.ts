export * from "../lot-460/helpers";

import type { CardDefinition, Step } from "@/lib/sim/engine";

export const unitDef = (
  id: string,
  might: number,
  extra: Partial<CardDefinition> = {},
): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
  ...extra,
});

export const spellDef = (
  id: string,
  effect: Step,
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
