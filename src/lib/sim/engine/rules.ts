/**
 * The pluggable parts of the rules (`EngineRules`), built from pure defaults.
 *
 * They reach the reducers and the chain with every call, like `defs`
 * (`applyIntent` → `ReducerContext` → `ChainContext`), instead of living in a
 * module-level registry: the result of an intent depends only on the state,
 * the intent and this context, never on import order or on earlier calls.
 */

import { DEFAULT_COMBAT_RULES, type CombatRules } from "./combat";
import { InternalEngineError } from "./errors";
import type { ChainItemHandler, EngineRules, SpellResolver } from "./chain";
import type { EffectProvider } from "./layers";
import { PLAY_ITEM_TYPES } from "./play";
import { STANDARD_MOVE_DESTINATIONS, type StandardMoveRule } from "./standard-move";

/** 359.3.d with no script: the spell has no effect and goes to the Trash (by the chain). */
export const noSpellEffect: SpellResolver = () => {};

/** The rules every call uses unless it passes its own. */
export const DEFAULT_RULES: EngineRules = Object.freeze({
  resolveSpell: noSpellEffect,
  itemTypes: PLAY_ITEM_TYPES,
  effectProviders: Object.freeze([]),
  combat: DEFAULT_COMBAT_RULES,
  standardMoveDestinations: STANDARD_MOVE_DESTINATIONS,
});

export interface EngineRulesInput {
  readonly resolveSpell?: SpellResolver;
  /** Extra Chain Item types; a built-in one cannot be replaced. */
  readonly itemTypes?: Readonly<Record<string, ChainItemHandler>>;
  /** The passive-effect providers (`layers.ts`), in order. */
  readonly effectProviders?: readonly EffectProvider[];
  /** Combat hooks to replace; the others keep their defaults. */
  readonly combat?: Partial<CombatRules>;
  /** Replaces the Standard Move Origin → Destination rules (144.4); keep the defaults by spreading them. */
  readonly standardMoveDestinations?: readonly StandardMoveRule[];
}

/** The default rules with `input` on top. Replacing a built-in item type is an engine bug. */
export function engineRules(input: EngineRulesInput = {}): EngineRules {
  const extra = input.itemTypes ?? {};
  for (const type of Object.keys(extra)) {
    if (Object.hasOwn(PLAY_ITEM_TYPES, type)) {
      throw new InternalEngineError(`Chain item type ${type} is built in`);
    }
  }
  return Object.freeze({
    resolveSpell: input.resolveSpell ?? noSpellEffect,
    itemTypes: Object.freeze({ ...PLAY_ITEM_TYPES, ...extra }),
    effectProviders: Object.freeze([...(input.effectProviders ?? [])]),
    combat: Object.freeze({
      start: input.combat?.start ?? DEFAULT_COMBAT_RULES.start,
      designated: input.combat?.designated ?? DEFAULT_COMBAT_RULES.designated,
      damage: input.combat?.damage ?? DEFAULT_COMBAT_RULES.damage,
      resolution: input.combat?.resolution ?? DEFAULT_COMBAT_RULES.resolution,
    }),
    standardMoveDestinations: Object.freeze([
      ...(input.standardMoveDestinations ?? STANDARD_MOVE_DESTINATIONS),
    ]),
  });
}
