/**
 * The six Basic Runes (164). Each has exactly two abilities (164.2):
 * `[Reaction][>] [E]: Add [1]` and `[Reaction][>] Recycle this: Add [C]`, where
 * [C] is the rune's own domain (163.2.a.1). Runes are not permanents
 * (161.1.a); the abilities work in their controller's Base.
 */

import type { Ability } from "@/lib/sim/engine";

import type { CardScript } from "../schema";

/** 164.2: the two Add abilities every Basic Rune has. Ids match `activateRune`'s `ability`. */
export const BASIC_RUNE_ABILITIES = [
  {
    id: "exhaust",
    kind: "activated",
    keywords: [{ id: "reaction" }],
    cost: { exhaustSelf: true },
    effect: { kind: "add", energy: 1 },
  },
  {
    id: "recycle",
    kind: "activated",
    keywords: [{ id: "reaction" }],
    cost: { recycleSelf: true },
    effect: { kind: "add", power: ["C"] },
  },
] as const satisfies readonly Ability[];

const basicRune = (name: string): CardScript => ({
  name,
  abilities: [...BASIC_RUNE_ABILITIES],
});

export const BASIC_RUNE_SCRIPTS: readonly CardScript[] = [
  basicRune("Body Rune"),
  basicRune("Calm Rune"),
  basicRune("Chaos Rune"),
  basicRune("Fury Rune"),
  basicRune("Mind Rune"),
  basicRune("Order Rune"),
];
